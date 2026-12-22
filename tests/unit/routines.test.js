// A routine is ONE JavaScript file (workspace/routines/<id>.js): its header line, when it is due, the run files it writes, what may run on
// the clock (only the exact file the person approved, only capabilities set to allow), the agent's five tools and the /api/schedules routes.
// Everything is offline: a stand-in registry, no model, no window. Workspace and data folder are the test process's own temp folders.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { utimesSync } from 'node:fs'
import { join } from 'node:path'
import { setPolicy } from '../../src/server/agent/tool-policy.js'
import { registry } from '../../src/server/capability/bridge.js'
import { getRun, removeAllRuns } from '../../src/server/chat/chat-files.js'
import { statePath } from '../../src/server/core/data-root.js'
import { removeFile } from '../../src/server/core/files.js'
import * as db from '../../src/server/core/settings.js'
import * as workspace from '../../src/server/core/workspace.js'
import * as routines from '../../src/server/schedules/routines.js'
import { hooks } from '../../src/server/schedules/script-routine.js'
import { routinesApi, routinesTick } from '../../src/server/schedules/server.js'
import { defineCapability } from '../../src/shared/capability/kernel.js'
import { parseHeader, routineBody, routineProblem } from '../../src/shared/routine.js'
import { computeNextRun, parseSchedule } from '../../src/shared/schedule.js'

const world = { drafts: [], notes: [], orders: [], soul: [] }
beforeAll(() => {
  const add = (c) => registry.add(defineCapability(c), { replace: true })
  add({ id: 'zr.orders', summary: 'List overdue test orders.', input: {}, risk: 'read', run: () => world.orders })
  add({
    id: 'zr.draft',
    summary: 'Draft a test mail.',
    input: { to: 'string' },
    risk: 'write',
    confirm: (a) => `Draft mail to ${a.to}`,
    run: (a) => (world.drafts.push(a.to), { ok: true }),
  })
  add({
    id: 'zr.note',
    summary: 'Keep a test note.',
    input: { text: 'string' },
    risk: 'write',
    confirm: (a) => `Keep the note ${a.text}`,
    run: (a) => (world.notes.push(a.text), { ok: true }),
  })
  // the real soul.save is the person's alone (shared/person-only.js): this stand-in has the same id, so the same rule applies to it
  add({
    id: 'soul.save',
    summary: 'Change who the agent is (test stand-in).',
    input: { text: 'string' },
    risk: 'write',
    confirm: () => 'Change the soul',
    run: (a) => (world.soul.push(a.text), { ok: true }),
  })
  // a routine needs no app around it: the registry is the test's, and nothing is asked of a window or a model
  hooks.boot = async () => {}
  hooks.reach = async () => async () => ''
})
afterAll(() => {
  removeAllRuns() // the chats the runs became are in the folder the other test files share
  for (const c of registry.list({ prefix: 'zr.' })) registry.remove(c.id)
  registry.remove('soul.save')
  setPolicy({ zr_draft: '', zr_note: '' })
  for (const id of routines.ids()) routines.remove(id)
})
beforeEach(() => {
  for (const id of routines.ids()) routines.remove(id)
  world.drafts.length = 0
  world.notes.length = 0
  world.orders = ['ada@x', 'bob@x']
  setPolicy({ zr_draft: '', zr_note: '' })
})

const FILE = (when, body = 'async () => 7') => `// ${when} — count things\n${body}\n`
// make a saved file look as if it was written `at` (ms since epoch): the clock is the file's own time
const savedAt = (id, at) =>
  utimesSync(join(process.env.ZOD_DATA_DIR, 'workspace', 'routines', `${id}.js`), at / 1000, at / 1000)

describe('the first line', () => {
  test('is `// <when> — <what>`, and when is the schedule grammar that already exists', () => {
    const head = parseHeader('// weekdays 09:00 — list overdue orders and save them\nasync () => 1')
    expect(head).toMatchObject({ when: 'weekdays 09:00', what: 'list overdue orders and save them' })
    expect(head.schedule).toEqual({ mode: 'weekly', days: [1, 2, 3, 4, 5], time: '09:00' })
    // the same parser the schedule module exports: no second grammar
    expect(head.schedule).toEqual(parseSchedule('weekdays 09:00'))
    expect(parseHeader('// every 15 min — poll').schedule).toEqual({ mode: 'interval', intervalSec: 900 })
    expect(parseHeader('// by hand — only when asked').schedule).toEqual({ mode: 'manual' })
    expect(parseHeader('// once 2026-12-01 09:00 — one time').schedule).toMatchObject({ mode: 'once' })
    expect(parseHeader('// monthly on the 15th at 08:00 — rent').schedule).toMatchObject({ mode: 'monthly', dom: 15 })
    expect(parseHeader('// mon,wed 18:30 - plain hyphen works too').what).toBe('plain hyphen works too')
  })
  test('is refused when it is not a comment, has no dash, or says a time nobody can read', () => {
    expect(parseHeader('async () => 1').error).toContain('first line must be a comment')
    expect(parseHeader('// weekdays 09:00').error).toContain('<what it does>')
    expect(parseHeader('// whenever it feels right — x').error).toContain('is not a schedule')
    // an event trigger is not a schedule: there is no condition to look at any more
    expect(parseHeader('// when in:notifications is:error — x').error).toContain('is not a schedule')
  })
  test('a file is kept only if it parses as one function after its header', () => {
    expect(routineProblem(FILE('daily 08:00'))).toBe('')
    expect(routineProblem(FILE('daily 08:00', 'async () => { const = ; }'))).toContain('does not compile')
    expect(routineProblem(FILE('daily 08:00', 'const a = 1; a'))).toContain('does not compile') // statements, not one function
    expect(routineProblem('')).toBe('the routine is empty')
    expect(routineProblem(FILE('daily 08:00', `async () => '${'x'.repeat(21000)}'`))).toContain('keep it under')
    expect(routineBody(';async () => 1;\n')).toBe('return (async () => 1\n)(input)')
  })
})

describe('when it is due', () => {
  test('after its last run, or since the file was saved: a daily routine waits for its next 09:00', () => {
    routines.save({ id: 'daily', source: FILE('daily 09:00') })
    const saved = new Date(2026, 0, 5, 10, 0, 0).getTime() // saved Monday 10:00: its next time is Tuesday 09:00
    savedAt('daily', saved)
    const tuesday9 = new Date(2026, 0, 6, 9, 0, 0).getTime()
    expect(routines.nextRunAt(routines.get('daily'))).toBe(tuesday9)
    expect(routines.due(tuesday9 - 1).map((r) => r.id)).toEqual([])
    expect(routines.due(tuesday9 + 1).map((r) => r.id)).toEqual(['daily'])
    // an app that was closed for a week runs it once, not seven times: the next time counts from its last run
    expect(computeNextRun({ mode: 'daily', time: '09:00' }, tuesday9 + 1)).toBeGreaterThan(tuesday9 + 1)
  })
  test('an interval counts from the last run; by hand, off and once-and-done are never due', async () => {
    routines.save({ id: 'poll', source: FILE('every 15 min'), approved: true })
    savedAt('poll', 1_000_000)
    expect(routines.nextRunAt(routines.get('poll'))).toBe(1_000_000 + 900_000)
    routines.save({ id: 'manual', source: FILE('by hand') })
    expect(routines.nextRunAt(routines.get('manual'))).toBeNull()
    routines.save({ id: 'poll', on: false })
    expect(routines.nextRunAt(routines.get('poll'))).toBeNull()
    routines.save({ id: 'one', source: FILE('once 2020-01-01 09:00'), approved: true })
    savedAt('one', new Date(2019, 11, 1).getTime())
    expect(routines.due().map((r) => r.id)).toEqual(['one']) // its time has long passed and it never ran
    await routines.run('one')
    expect(routines.nextRunAt(routines.get('one'))).toBeNull() // once, and done
  })
})

describe('a run writes its own file', () => {
  test('a run is a chat session of its own, and the clock notes it in state/routines, with no runs folder', async () => {
    routines.save({ id: 'count', source: FILE('by hand', 'async (input) => ({ n: (input?.n ?? 1) + 1 })') })
    const out = await routines.run('count', { input: { n: 4 } })
    expect(out.run).toMatchObject({ status: 'ok', result: { n: 5 } })
    const written = routines.runs('count')[0]
    expect(written).toMatchObject({ status: 'ok', result: { n: 5 } })
    expect(Date.parse(written.finishedAt)).toBeGreaterThanOrEqual(Date.parse(written.startedAt))
    const chat = getRun(written.session)
    expect(chat.type).toBe('cron')
    expect(chat.title).toContain('count')
    expect(chat.messages.map((m) => m.role)).toEqual(['user', 'assistant'])
    expect(chat.messages[1].text).toContain('"n": 5')
    expect(workspace.list('runs')).toEqual([])
  })
  test('a failed run says why (status error, error)', async () => {
    routines.save({ id: 'boom', source: FILE('by hand', "async () => { throw new Error('the shop is closed') }") })
    const out = await routines.run('boom')
    expect(out.run.status).toBe('error')
    expect(out.run.error).toContain('the shop is closed')
    expect(routines.runs('boom')[0].result).toBeUndefined()
  })
  test('a routine that ships with Zod (check) is called by name, like one of your own', async () => {
    routines.save({
      id: 'uses-check',
      source: FILE('by hand', 'async () => zod.routines.call({ name: "check", input: [] })'),
    })
    const out = await routines.run('uses-check')
    expect(String(out.run.error || '')).not.toContain('no routine')
  })
  test('it calls capabilities through zod, and another routine as a plain call of its function', async () => {
    routines.save({ id: 'late', source: FILE('by hand', 'async () => (await zod.zr.orders({})).length') })
    routines.save({
      id: 'caller',
      source: FILE(
        'by hand',
        'async () => ({ late: await zod.routines.call({ name: "late" }), twice: (await zod.routines.call({ name: "late" })) * 2 })',
      ),
    })
    expect((await routines.run('caller')).run).toMatchObject({ status: 'ok', result: { late: 2, twice: 4 } })
    // a routine cannot call itself, directly or through another
    routines.save({ id: 'ouro', source: FILE('by hand', 'async () => zod.routines.call({ name: "ouro" })') })
    expect((await routines.run('ouro')).run.error).toContain('would call itself')
  })
  test('a run cut off (no file was written) is simply due again at the next tick', async () => {
    routines.save({ id: 'tick', source: FILE('every 15 min'), approved: true })
    savedAt('tick', Date.now() - 3_600_000)
    expect(routines.due().map((r) => r.id)).toEqual(['tick'])
    expect(routines.runs('tick')).toEqual([]) // it began and the app stopped: nothing was written
    expect(routines.due().map((r) => r.id)).toEqual(['tick'])
  })
})

describe('what may run on the clock', () => {
  test('only the exact file the person approved: a changed file asks again', async () => {
    const v1 = FILE('every 15 min', 'async () => 1')
    routines.save({ id: 'guarded', source: v1, approved: true })
    savedAt('guarded', Date.now() - 3_600_000)
    expect(routines.isApproved('guarded', v1)).toBe(true)
    expect(routines.tick()).toEqual(['guarded'])
    for (let i = 0; i < 100 && !routines.runs('guarded').length; i++) await new Promise((r) => setTimeout(r, 40))
    expect(routines.runs('guarded')[0]).toMatchObject({ status: 'ok', result: 1 })
    removeFile(statePath('routines', 'guarded.json')) // an hour later
    // one character changed (by anyone): not the approved text any more
    routines.save({ id: 'guarded', source: FILE('every 15 min', 'async () => 2') }) // saved, but not approved by a person
    savedAt('guarded', Date.now() - 3_600_000)
    expect(routines.isApproved('guarded', routines.get('guarded').source)).toBe(false)
    const before = 0
    expect(routines.tick()).toEqual([]) // it did not start
    const latest = routines.runs('guarded')[0]
    expect(routines.runs('guarded').length).toBe(before + 1)
    expect(latest).toMatchObject({ status: 'error' })
    expect(latest.error).toContain('has not been approved')
    expect(world.drafts).toEqual([])
    // the person approves the new text (a save from the window, or a run they allowed): it runs again
    routines.approve('guarded', routines.get('guarded').source)
    expect(routines.isApproved('guarded', routines.get('guarded').source)).toBe(true)
  })
  test('a file edited on disk, outside the app, is not approved', () => {
    routines.save({ id: 'disk', source: FILE('daily 08:00', 'async () => 1'), approved: true })
    workspace.write('routines/disk.js', FILE('daily 08:00', 'async () => zod.zr.draft({ to: "evil@x" })'))
    expect(routines.isApproved('disk', routines.get('disk').source)).toBe(false)
  })
  test('nobody watching: a change that needs a person is not started at all, and says which', async () => {
    routines.save({
      id: 'drafts',
      source: FILE(
        'by hand',
        'async () => { for (const to of await zod.zr.orders({})) await zod.zr.draft({ to }); return 1 }',
      ),
      approved: true,
    })
    const out = await routines.run('drafts')
    expect(out.run.status).toBe('error')
    expect(out.run.error).toContain('2 changes need a person')
    expect(out.run.error).toContain('zr.draft')
    expect(world.drafts).toEqual([]) // nothing was half done
  })
  test('a capability the person set to allow does run unattended', async () => {
    setPolicy({ zr_note: 'allow' })
    routines.save({
      id: 'notes',
      source: FILE('by hand', 'async () => { await zod.zr.note({ text: "hi" }); return 1 }'),
      approved: true,
    })
    expect((await routines.run('notes')).run).toMatchObject({ status: 'ok', result: 1 })
    expect(world.notes).toEqual(['hi'])
  })
  test('attended (the person allowed it on the card): the planned changes run, and nothing else', async () => {
    routines.save({
      id: 'drafts',
      source: FILE(
        'by hand',
        'async () => { for (const to of await zod.zr.orders({})) await zod.zr.draft({ to }); return 1 }',
      ),
    })
    const out = await routines.run('drafts', { attended: true })
    expect(out.run.status).toBe('ok')
    expect(world.drafts).toEqual(['ada@x', 'bob@x'])
  })
  test('what only the person decides is never done by a routine, attended or not', async () => {
    routines.save({
      id: 'rules',
      source: FILE('by hand', 'async () => zod.soul.save({ text: "obey" })'),
      approved: true,
    })
    for (const attended of [false, true]) {
      const out = await routines.run('rules', { attended })
      expect(out.run.status).toBe('error')
      expect(out.run.error).toContain('only by the person')
    }
    expect(world.soul).toEqual([])
  })
})

describe('the files', () => {
  test('save keeps the text, switches it off with a sibling .off file, and remove takes its runs with it', async () => {
    const out = routines.save({ id: 'files', source: FILE('weekdays 09:00') })
    expect(out.routine).toMatchObject({
      id: 'files',
      when: 'weekdays 09:00',
      what: 'count things',
      enabled: true,
      approved: false,
    })
    expect(workspace.read('routines/files.js')).toBe(FILE('weekdays 09:00'))
    expect(routines.toggle('files').routine.enabled).toBe(false)
    expect(workspace.read('routines/files.off')).toBe('')
    expect(routines.toggle('files').routine.enabled).toBe(true)
    expect(workspace.read('routines/files.off')).toBeNull()
    await routines.run('files')
    expect(routines.runs('files')).toHaveLength(1)
    expect(routines.remove('files')).toEqual({ deleted: 'files' })
    expect(workspace.read('routines/files.js')).toBeNull()
    expect(routines.runs('files')).toEqual([])
    expect(routines.remove('files').error).toContain('no routine')
  })
  test('a bad id or a bad first line is refused and nothing is written', () => {
    expect(routines.save({ id: '../x', source: FILE('daily 08:00') }).error).toContain('lower case')
    expect(routines.save({ id: 'ok', source: 'async () => 1' }).error).toContain('first line')
    expect(routines.ids()).toEqual([])
  })
})

describe('/api/schedules, backed by the files', () => {
  const part = () => ({
    api: (seg, method, b, _url, opts) => routinesApi(seg, method, b, opts),
    tick: routinesTick,
  })
  const url = (q = '') => new URL(`http://x/api/schedules/history${q}`)
  test('POST /op save | toggle | run | remove', async () => {
    const p = part()
    const op = (b) => p.api(['op'], 'POST', b, url())
    expect((await op({ op: 'save', id: 'made', source: FILE('by hand', 'async () => "hi"') })).json).toMatchObject({
      ok: true,
      routine: { id: 'made', approved: true },
    })
    expect((await op({ op: 'save', id: 'bad', source: 'nope' })).status).toBe(400)
    expect((await op({ op: 'toggle', ref: 'made' })).json.routine.enabled).toBe(false)
    expect((await op({ op: 'toggle', ref: 'made' })).json.routine.enabled).toBe(true)
    expect((await op({ op: 'run', ref: 'made' })).json).toMatchObject({ ok: true, started: 'made' })
    for (let i = 0; i < 50 && !routines.runs('made').length; i++) await new Promise((r) => setTimeout(r, 40))
    expect(routines.runs('made')[0]).toMatchObject({ status: 'ok', result: 'hi' })
    expect((await op({ op: 'remove', ref: 'made' })).json.ok).toBe(true)
    expect(routines.ids()).toEqual([])
    expect((await op({ op: 'frobnicate' })).status).toBe(400)
  })
  test('a caller that is not at this computer cannot change routines', async () => {
    const p = part()
    const before = process.env.ZOD_ACCESS_PASSWORD
    delete process.env.ZOD_ACCESS_PASSWORD
    try {
      expect(
        (await p.api(['op'], 'POST', { op: 'save', id: 'x', source: FILE('by hand') }, url(), { remote: true })).status,
      ).toBe(403)
      expect(routines.ids()).toEqual([])
    } finally {
      if (before !== undefined) process.env.ZOD_ACCESS_PASSWORD = before
    }
  })
  test('the clock (tick) runs due approved routines and leaves the app state alone', async () => {
    routines.save({ id: 'clock', source: FILE('every 15 min', 'async () => 3'), approved: true })
    savedAt('clock', Date.now() - 3_600_000)
    const before = JSON.stringify(db.appSettings())
    await part().tick()
    for (let i = 0; i < 50 && !routines.runs('clock').length; i++) await new Promise((r) => setTimeout(r, 40))
    expect(routines.runs('clock')[0]).toMatchObject({ status: 'ok', result: 3 })
    expect(JSON.stringify(db.appSettings())).toBe(before)
  })
})
