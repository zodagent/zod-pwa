// A routine can be an ordinary program in another language: it runs with its own runtime, only when approved, with a clean environment.
import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let base
const saved = { d: process.env.ZOD_DATA_DIR, c: process.env.ZOD_CONFIG_DIR, k: process.env.SECRET_FOR_TEST }
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'zod-prog-'))
  mkdirSync(join(base, 'env'))
  process.env.ZOD_DATA_DIR = join(base, 'env')
  process.env.ZOD_CONFIG_DIR = join(base, 'cfg')
  process.env.SECRET_FOR_TEST = 'sk-in-the-environment-0123456789abcdef'
})
afterEach(() => {
  for (const [k, v] of [
    ['ZOD_DATA_DIR', saved.d],
    ['ZOD_CONFIG_DIR', saved.c],
    ['SECRET_FOR_TEST', saved.k],
  ]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  rmSync(base, { recursive: true, force: true })
})

test('a Python routine and a shell routine are listed, approved by their file, run with JSON in and out', async () => {
  const R = await import('../../src/server/schedules/routines.js')
  const py =
    '#!/usr/bin/env python3\n# weekdays 09:00 — add the numbers\nimport sys, json\nd = json.load(sys.stdin) or {}\nprint(json.dumps({"sum": sum(d.get("n", []))}))\n'
  expect(R.save({ id: 'adder', source: py, ext: 'py' }).routine.when).toBe('weekdays 09:00')
  expect(R.ids()).toContain('adder')
  expect(R.get('adder').ext).toBe('py')
  // not approved: it does not run, attended or not
  expect((await R.run('adder', { attended: true, input: { n: [1, 2] } })).run.status).toBe('error')
  R.approve('adder', R.get('adder').source)
  const ok = await R.run('adder', { input: { n: [1, 2, 3] } })
  expect(ok.run.status).toBe('ok')
  expect(ok.run.result).toEqual({ sum: 6 })
  // changing the file takes the approval away
  R.save({ id: 'adder', source: py.replace('sum(', 'max('), ext: 'py' })
  expect((await R.run('adder', { input: { n: [1] } })).run.status).toBe('error')
  // a shell routine: failure is the exit code and stderr, and no key of the app's environment reaches it
  const sh =
    '# daily 08:00 — show what it can see\nif [ -n "$SECRET_FOR_TEST" ]; then echo leaked >&2; exit 3; fi\necho \'{"clean":true}\'\n'
  R.save({ id: 'peek', source: sh, ext: 'sh', approved: true })
  const r = await R.run('peek')
  expect(r.run.status).toBe('ok')
  expect(r.run.result).toEqual({ clean: true })
  R.save({ id: 'boom', source: '# daily 08:00 — fail\necho nope >&2\nexit 2\n', ext: 'sh', approved: true })
  const f = await R.run('boom')
  expect(f.run.status).toBe('error')
  expect(f.run.error).toContain('nope')
  // every run says how it went, and pressing it opens that routine
  const { readNotifications } = await import('../../src/server/core/notifications.js')
  const notes = readNotifications()
  expect(notes.find((n) => n.title === 'boom failed')).toMatchObject({ tone: 'error' })
  expect(notes.find((n) => n.title === 'boom failed').sessionId).toMatch(/^routine-boom-/) // pressing it opens the chat of the run
  expect(notes.find((n) => n.title === 'peek finished')).toMatchObject({ tone: 'success' })
  expect(notes.find((n) => n.title === 'peek finished').sessionId).toMatch(/^routine-peek-/)
})

test('a JavaScript routine still works as before, and an unknown extension is not a routine', async () => {
  const R = await import('../../src/server/schedules/routines.js')
  R.save({ id: 'js1', source: '// daily 08:00 — one\nasync () => 1', approved: true })
  expect(R.get('js1').ext).toBe('js')
  expect((await R.run('js1', { attended: true })).run.status).toBe('ok')
  expect(R.save({ id: 'bad', source: 'no header', ext: 'py' }).error).toMatch(/first line/)
})
