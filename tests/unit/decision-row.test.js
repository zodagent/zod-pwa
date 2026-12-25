import { expect, test } from 'bun:test'
import { decisionHead, parseDecision } from '../../src/client/three/canvas/decisionParse.js'

// the lines are the ones the live app wrote for a real run (a detailed task on the published page)
const CHOSE =
  'Chose memory_recall: typesafe/jev-1.16: earlier notes matter 84% · zod_status 92% · plan 8% · tools_search 0% | done 0% · needs person 11% · stuck 1% · needs memory 84% · 936 ms'

test('a "Chose" line is Zod chose <tool>, and opens into who decided, what, the odds, what it judged and the time', () => {
  expect(decisionHead({ decision: CHOSE })).toEqual({
    verb: 'Zod System 1',
    subj: 'chose memory_recall',
    src: 'decision',
  })
  const rows = Object.fromEntries(parseDecision(CHOSE))
  expect(rows.by).toBe('Zod System 1 · the decision model typesafe/jev-1.16')
  expect(rows.chose).toBe('memory_recall')
  expect(rows.odds).toContain('zod_status 92%')
  expect(oddsOnce('answer 95% · answer 95% · x 1%')).toBe('answer 95% · x 1%')
  expect(rows.judged).toContain('stuck 1%')
  expect(rows.judged).not.toContain('936')
  expect(rows.took).toBe('936 ms')
})

test('the other lines say whose work they are, and keep a plain "what" row', () => {
  expect(
    decisionHead({ verb: 'Consulted', decision: 'Consulting the chat model for the arguments of models_list' }),
  ).toEqual({
    verb: 'Zod System 1',
    subj: 'Consulting the chat model for the arguments of models_list',
    src: 'decision',
  })
  expect(
    decisionHead({ verb: 'Pinned', decision: 'x/y:free answered: keeping it for the rest of this run' }).verb,
  ).toBe('Zod System 2')
  expect(decisionHead({ decision: 'Chose to answer: typesafe/jev-1.16: a 1%' })).toEqual({
    verb: 'Zod System 1',
    subj: 'chose answer',
    src: 'decision',
  })
  expect(parseDecision('Writing the reply: first word after 719 ms')).toEqual([
    ['by', 'Zod'],
    ['what', 'Writing the reply: first word after 719 ms'],
  ])
  expect(parseDecision(undefined)).toEqual([
    ['by', 'Zod'],
    ['what', ''],
  ])
})

test('the local network has its own row: Zod System 3, its choice, margin, whether it acted, and its time', () => {
  const line = 'System 3: continue | margin 2.32 | watching: the decision model decides | 0.3 ms'
  expect(decisionHead({ decision: line, local: 1, verb: '' })).toEqual({
    verb: 'Zod System 3',
    subj: 'continue',
    src: 'local',
    local: true,
  })
  const rows = Object.fromEntries(parseDecision(line))
  expect(rows.by).toBe('Zod System 3 · the metacognitive network, on this device')
  expect(rows.chose).toBe('continue')
  expect(rows.margin).toBe('2.32')
  expect(rows.status).toContain('watching')
  expect(rows.took).toBe('0.3 ms')
  expect(decisionHead({ decision: CHOSE }).local).toBeUndefined() // the API decision model keeps its own look
})

test('an older saved line (Local model: / System 0:) is still read as the local network', async () => {
  const { parseDecision } = await import('../../src/client/three/canvas/decisionParse.js')
  for (const p of ['Local model: ', 'System 0: ', 'System 3: '])
    expect(Object.fromEntries(parseDecision(`${p}continue | margin 2.1 | watching: x | 0.2 ms`)).chose).toBe('continue')
})

test('each row is told apart by who did the work: decision model, local model, chat model, or Zod itself', async () => {
  const { sourceOf, sourcesOf } = await import('../../src/client/three/canvas/decisionParse.js')
  expect(sourceOf({ decision: CHOSE })).toBe('decision')
  expect(sourceOf({ decision: 'Consulting the chat model for the arguments of models_list', verb: 'Consulted' })).toBe(
    'decision',
  ) // the decision model asking for help
  expect(sourceOf({ decision: 'Writing the reply: first word after 1.3 s, whole answer in 31 s', verb: 'Timed' })).toBe(
    'chat',
  )
  expect(sourceOf({ decision: 'x/y:free answered: keeping it for the rest of this run', verb: 'Pinned' })).toBe('chat')
  expect(
    sourceOf({
      decision: 'System 3: continue | margin 2.32 | watching: the decision model decides | 0.3 ms',
      local: 1,
    }),
  ).toBe('local')
  expect(sourceOf({ decision: 'The whole reply took 97 s: 5 decisions 5.5 s, 3 chat model requests 86 s' })).toBe('zod')
  expect(decisionHead({ decision: CHOSE })).toEqual({
    verb: 'Zod System 1',
    subj: 'chose memory_recall',
    src: 'decision',
  })
  expect(decisionHead({ decision: 'Writing the reply: x', verb: 'Timed' }).verb).toBe('Zod System 2')
  const list = [
    { name: 'decision', args: { decision: CHOSE }, durationMs: 900 },
    { name: 'decision', args: { decision: CHOSE }, durationMs: 100 },
    {
      name: 'decision',
      args: { decision: 'System 3: continue | margin 2 | watching: x | 0.2 ms', local: 1 },
      durationMs: 0,
    },
    { name: 'decision', args: { decision: 'Writing the reply: x', verb: 'Timed' }, durationMs: 31000 },
    { name: 'decision', args: { decision: 'The whole reply took 97 s' }, durationMs: 0 },
    { name: 'zod_status', args: {}, durationMs: 400 },
  ]
  expect(sourcesOf(list)).toEqual([
    { src: 'decision', n: 2, ms: 1000 },
    { src: 'chat', n: 1, ms: 31000 },
    { src: 'local', n: 1, ms: 0 },
    { src: 'tool', n: 1, ms: 400 },
  ])
})

const oddsOnce = (t) => Object.fromEntries(parseDecision(`Chose a: m: ${t} | done 1%`)).odds
