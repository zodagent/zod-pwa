import { expect, test } from 'bun:test'
import { CAUSE, createGate, VERDICT } from '../../src/client/runtime/browser-hub/gate.js'
import { hash } from '../../src/client/runtime/browser-hub/state-store.js'

/** A gate with a scripted person (`answers`), a scripted decision model (`doubts`: the reason it gives, or '' for fine), and the notes it kept. */
function setup({ settings = {}, person = true, doubts = '', decider = true } = {}) {
  const notes = []
  const asked = []
  const shown = []
  const { gate } = createGate({
    approve: async (_run, _mid, text) => {
      asked.push(text)
      return person
    },
    show: (_st, text) => shown.push(text),
    note: (_st, row) => notes.push(row),
  })
  const st = {
    runId: 'r',
    mid: 'm',
    settings,
    times: [],
    signal: new AbortController().signal,
    decider: decider ? { gate: async () => ({ verdict: doubts ? 'ask' : 'allow', why: doubts, scores: '' }) } : null,
  }
  return { gate, st, notes, asked, shown }
}
const read = { name: 'fs_read' }
const write = { name: 'fs_write' }

test('Auto mode: runs without asking, noted as allowed by Auto', async () => {
  const t = setup({ settings: { yolo: true } })
  expect(await t.gate(t.st, write, { path: 'a' })).toBe('')
  expect(t.asked).toHaveLength(0)
  expect(t.notes[0]).toEqual({ tid: hash('fs_write'), risk: 1, verdict: VERDICT.ran, cause: CAUSE.auto, wait: 0 })
})

test('a looking-only tool runs by the setting, and a change in Ask mode asks and is approved', async () => {
  const t = setup({})
  expect(await t.gate(t.st, read, { path: 'a' })).toBe('')
  expect(t.notes[0]).toMatchObject({ risk: 0, verdict: VERDICT.ran, cause: CAUSE.allowed })
  expect(await t.gate(t.st, write, { path: 'a' })).toBe('')
  expect(t.asked).toHaveLength(1)
  expect(t.notes[1]).toMatchObject({ risk: 1, verdict: VERDICT.approved, cause: CAUSE.setting })
  expect(t.notes[1].wait).toBeGreaterThanOrEqual(0)
})

test('the person says no: the call is refused and the refusal is noted', async () => {
  const t = setup({ person: false })
  expect(await t.gate(t.st, write, { path: 'a' })).toBe('the person did not allow it')
  expect(t.notes[0]).toMatchObject({ verdict: VERDICT.refused, cause: CAUSE.setting })
})

test('a setting that denies blocks without asking; a background agent may only look', async () => {
  const deny = setup({ settings: { permAsk: 'deny' } })
  expect(await deny.gate(deny.st, write, { path: 'a' })).toContain('blocked in Settings')
  expect(deny.asked).toHaveLength(0)
  expect(deny.notes[0]).toMatchObject({ verdict: VERDICT.blocked, cause: CAUSE.denied })

  const sub = setup({ settings: { subAgent: true, yolo: true } })
  expect(await sub.gate(sub.st, write, { path: 'a' })).toContain('only looks')
  expect(sub.notes[0]).toMatchObject({ verdict: VERDICT.blocked, cause: CAUSE.lookOnly })
  expect(await sub.gate(sub.st, read, { path: 'a' })).toBe('') // looking is fine
})

test('a rule always asks, even in a mode that would run it, and says so', async () => {
  const t = setup({ settings: { permAsk: 'allow' } })
  expect(await t.gate(t.st, { name: 'fs_read' }, { path: '/home/me/.env' })).toBe('')
  expect(t.asked[0]).toContain('secrets')
  expect(t.notes[0]).toMatchObject({ verdict: VERDICT.approved, cause: CAUSE.rule })
})

test('with changes allowed, the decision model checks each one: cleared runs, doubted asks the person', async () => {
  const fine = setup({ settings: { permAsk: 'allow' } })
  expect(await fine.gate(fine.st, write, { path: 'a' })).toBe('')
  expect(fine.asked).toHaveLength(0)
  expect(fine.notes[0]).toMatchObject({ verdict: VERDICT.ran, cause: CAUSE.cleared })
  expect(fine.shown.some((x) => x.includes('fine to run without asking'))).toBe(true)

  const doubt = setup({ settings: { permAsk: 'allow' }, doubts: 'it overwrites a file' })
  expect(await doubt.gate(doubt.st, write, { path: 'a' })).toBe('')
  expect(doubt.asked[0]).toContain('it overwrites a file')
  expect(doubt.notes[0]).toMatchObject({ verdict: VERDICT.approved, cause: CAUSE.doubt })

  const none = setup({ settings: { permAsk: 'allow' }, decider: false }) // nobody to check it: allowed by the setting
  expect(await none.gate(none.st, write, { path: 'a' })).toBe('')
  expect(none.notes[0]).toMatchObject({ verdict: VERDICT.ran, cause: CAUSE.allowed })
})

test('a run stopped while the person was asked says so', async () => {
  const t = setup({ person: false })
  const ctl = new AbortController()
  ctl.abort()
  t.st.signal = ctl.signal
  expect(await t.gate(t.st, write, { path: 'a' })).toBe('the run was stopped')
})

test('every note is numbers only', async () => {
  const t = setup({ settings: { yolo: true } })
  await t.gate(t.st, write, { path: 'secret-file-name' })
  for (const v of Object.values(t.notes[0])) expect(typeof v).toBe('number')
})
