import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { forBell, newFeedback } from '../../src/client/three/canvas/feedback.js'
import { notesFromItems } from '../../src/client/three/zodLiveMap.js'

const dir = mkdtempSync(join(tmpdir(), 'zod-feedback-'))
const was = { ZOD_DATA_DIR: process.env.ZOD_DATA_DIR }
process.env.ZOD_DATA_DIR = join(dir, 'data')
let say
let readNotifications
beforeAll(async () => {
  ;({ say } = await import('../../src/server/core/feedback.js'))
  ;({ readNotifications } = await import('../../src/server/core/notifications.js'))
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

test('what is only "happening" or "done" is not kept in the bell, a problem is', () => {
  say('Looking at your screen…', 'progress')
  say('Clicked at 10, 20', 'success')
  say('Could not click', 'error', { detail: 'ydotool is needed' })
  say('Computer control is set up', 'success', { keep: true })
  const all = readNotifications()
  const by = Object.fromEntries(all.map((n) => [n.title, n]))
  expect(by['Looking at your screen…'].ephemeral).toBe(true)
  expect(by['Clicked at 10, 20'].ephemeral).toBe(true)
  expect(by['Could not click'].ephemeral).toBeUndefined()
  expect(by['Could not click'].tone).toBe('error')
  expect(by['Could not click'].body).toBe('ydotool is needed')
  expect(by['Computer control is set up'].ephemeral).toBeUndefined()
  expect(say('   ')).toBeNull()
})

test('a window toasts only what is new, never what was already there when it opened', () => {
  const now = Date.now()
  const mk = (id, tone, ago, extra = {}) => ({ id, title: id, tone, at: now - ago, ...extra })
  const seen = new Set()
  const first = notesFromItems([mk('old1', 'success', 1000), mk('old2', 'error', 3000)])
  expect(newFeedback(seen, first, now)).toEqual([]) // opening the window: nothing is toasted
  const next = notesFromItems([
    mk('fresh', 'success', 500, { ephemeral: true }),
    mk('bad', 'error', 200),
    mk('stale', 'info', 60_000),
    ...first.map((n) => ({ id: n.id, title: n.title, tone: 'info', at: n.t })),
  ])
  const out = newFeedback(seen, next, now)
  expect(out.map((t) => [t.msg, t.kind])).toEqual([
    ['bad', 'danger'], // newest first, as the bell lists them
    ['fresh', 'success'],
  ])
  expect(out[0].dur).toBeGreaterThan(out[1].dur) // a problem stays longer than a "done"
  expect(newFeedback(seen, next, now)).toEqual([]) // the same ones are not toasted twice
  expect(forBell(next).map((n) => n.id)).not.toContain('fresh')
})

test('the one-line preview of a notification is plain words, not markdown marks', async () => {
  const { plainText } = await import('../../src/client/three/canvas/feedback.js')
  expect(plainText('**Done**: see [the log](https://x.io/a) and `bun test`')).toBe('Done: see the log and bun test')
  expect(plainText('## Heading\n- one\n- two\n> quoted')).toBe('Heading one two quoted')
  expect(plainText('```js\nconst a = 1\n```')).toBe('const a = 1')
  expect(plainText('')).toBe('')
})

afterAll(() => {
  for (const [k, v] of [['ZOD_DATA_DIR', was.ZOD_DATA_DIR]]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
