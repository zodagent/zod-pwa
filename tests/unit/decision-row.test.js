import { expect, test } from 'bun:test'
import {
  decisionHead,
  modelOf,
  parseDecision,
  sourceOf,
  sourcesOf,
} from '../../src/client/three/canvas/decisionParse.js'

// the lines are the ones the live app wrote for a real run (a detailed task on the published page)
const CHOSE =
  'Chose memory_recall: typesafe/jev-1.16: earlier notes matter 84% · zod_status 92% · plan 8% · tools_search 0% | done 0% · needs person 11% · stuck 1% · needs memory 84% · 936 ms'
const LOCAL = 'System 3: continue | margin 2.32 | watching: the decision model decides | 0.3 ms'

test('System 1 and System 2 carry their own (third-party) model names and no Zod; System 3 is Zod with its version', () => {
  expect(decisionHead({ decision: CHOSE })).toEqual({
    verb: 'System 1 · typesafe/jev-1.16',
    subj: 'chose memory_recall',
    src: 'decision',
  })
  // the hub stamps the reply's real names; they win over a name read from the text
  const models = { chat: 'openrouter/free', decision: 'typesafe/jev-1.16' }
  expect(decisionHead({ decision: 'Writing the reply: x', verb: 'Timed', models }).verb).toBe(
    'System 2 · openrouter/free',
  )
  expect(decisionHead({ decision: 'Consulting the chat model', verb: 'Consulted', models }).verb).toBe(
    'System 1 · typesafe/jev-1.16',
  )
  expect(decisionHead({ decision: LOCAL, local: 1, v: 'e250e613' })).toEqual({
    verb: 'Zod System 3 · v e250e613',
    subj: 'continue',
    src: 'local',
    local: true,
  })
  for (const a of [{ decision: CHOSE }, { decision: 'Writing the reply: x', verb: 'Timed', models }])
    expect(decisionHead(a).verb.startsWith('Zod')).toBe(false)
  expect(modelOf({ decision: 'Writing the reply: x', verb: 'Timed' })).toBe('') // an older saved row: no name known
})

test('a "Chose" line opens into who decided, what, the odds, what it judged and the time', () => {
  const rows = Object.fromEntries(parseDecision(CHOSE))
  expect(rows.by).toBe('System 1 · the decision model typesafe/jev-1.16')
  expect(rows.chose).toBe('memory_recall')
  expect(rows.odds).toContain('zod_status 92%')
  expect(rows.judged).toContain('stuck 1%')
  expect(rows.judged).not.toContain('936')
  expect(rows.took).toBe('936 ms')
  const once = (t) => Object.fromEntries(parseDecision(`Chose a: m: ${t} | done 1%`)).odds
  expect(once('answer 95% · answer 95% · x 1%')).toBe('answer 95% · x 1%')
})

test('the other lines say whose work they are, and keep a plain "what" row', () => {
  expect(
    decisionHead({ verb: 'Consulted', decision: 'Consulting the chat model for the arguments of models_list' }),
  ).toEqual({ verb: 'System 1', subj: 'Consulting the chat model for the arguments of models_list', src: 'decision' })
  expect(
    decisionHead({ verb: 'Pinned', decision: 'x/y:free answered: keeping it for the rest of this run' }).verb,
  ).toBe('System 2')
  expect(decisionHead({ decision: 'Chose to answer: typesafe/jev-1.16: a 1%' })).toEqual({
    verb: 'System 1 · typesafe/jev-1.16',
    subj: 'chose answer',
    src: 'decision',
  })
  expect(
    parseDecision('Writing the reply: first word after 719 ms', 'chat', { models: { chat: 'openrouter/free' } }),
  ).toEqual([
    ['by', 'System 2 · the chat model openrouter/free'],
    ['what', 'Writing the reply: first word after 719 ms'],
  ])
  expect(parseDecision(undefined)).toEqual([
    ['by', 'Zod'],
    ['what', ''],
  ])
})

test('System 3 has its own row: its choice, margin, whether it acted, its time and which weights made it', () => {
  const rows = parseDecision(LOCAL, 'local', { v: 'e250e613', map: 2 })
  const by = Object.fromEntries(rows)
  expect(by.by).toBe('Zod System 3 · the metacognitive network, on this device')
  expect(by.version).toBe('weights e250e613 · mapping 2')
  expect(by.chose).toBe('continue')
  expect(by.margin).toBe('2.32')
  expect(by.status).toContain('watching')
  expect(by.took).toBe('0.3 ms')
  // older saved lines are still read as the same thing
  for (const p of ['Local model: ', 'System 0: ', 'System 3: '])
    expect(Object.fromEntries(parseDecision(`${p}continue | margin 2.1 | watching: x | 0.2 ms`)).chose).toBe('continue')
})

test('each row is told apart by who did the work, and a run is totalled per source with its model', () => {
  expect(sourceOf({ decision: CHOSE })).toBe('decision')
  expect(sourceOf({ decision: 'Consulting the chat model for the arguments of models_list', verb: 'Consulted' })).toBe(
    'decision',
  )
  expect(sourceOf({ decision: 'Writing the reply: first word after 1.3 s, whole answer in 31 s', verb: 'Timed' })).toBe(
    'chat',
  )
  expect(sourceOf({ decision: 'x/y:free answered: keeping it for the rest of this run', verb: 'Pinned' })).toBe('chat')
  expect(sourceOf({ decision: LOCAL, local: 1 })).toBe('local')
  expect(sourceOf({ decision: 'The whole reply took 97 s: 5 decisions 5.5 s, 3 chat model requests 86 s' })).toBe('zod')
  const models = { chat: 'openrouter/free', decision: 'typesafe/jev-1.16' }
  const list = [
    { name: 'decision', args: { decision: CHOSE, models }, durationMs: 900 },
    { name: 'decision', args: { decision: CHOSE, models }, durationMs: 100 },
    { name: 'decision', args: { decision: LOCAL, local: 1, v: 'e250e613' }, durationMs: 0 },
    { name: 'decision', args: { decision: 'Writing the reply: x', verb: 'Timed', models }, durationMs: 31000 },
    { name: 'decision', args: { decision: 'The whole reply took 97 s' }, durationMs: 0 },
    { name: 'zod_status', args: {}, durationMs: 400 },
  ]
  expect(sourcesOf(list)).toEqual([
    { src: 'decision', n: 2, ms: 1000, model: 'typesafe/jev-1.16' },
    { src: 'chat', n: 1, ms: 31000, model: 'openrouter/free' },
    { src: 'local', n: 1, ms: 0, model: 'v e250e613' },
    { src: 'tool', n: 1, ms: 400, model: '' },
  ])
})

test('a decision is one plain sentence that starts with who made it, and its numbers are kept for the Details fold', async () => {
  const { plainDecision, decisionDetails } = await import('../../src/client/three/canvas/decisionParse.js')
  const chose =
    'Chose browser_batch: typesafe/jev-1.16: browser_batch 56% · browser_eval 21% · browser_open 7% | done 8% · needs person 47% · stuck 89% · 799 ms'
  const models = { decision: 'typesafe/jev-1.16', chat: 'deepseek/deepseek-v4.1-flash-1214' }
  expect(plainDecision({ decision: chose }).text).toBe('jev-1.16 picked browser_batch (56% sure) in 799 ms')
  expect(
    plainDecision({
      decision: 'System 3: continue | margin 2.32 | watching: the decision model decides | 0.1 ms',
      local: 1,
      v: 'e250e613',
    }).text,
  ).toBe('Zod System 3 (v e250e613) said “continue” (margin 2.32) in 0.1 ms')
  expect(
    plainDecision({
      verb: 'Consulted',
      models,
      decision: 'Consulting the chat model for the arguments of browser_batch',
    }).text,
  ).toBe('jev-1.16 asked deepseek-v4.1-flash-1214 to write the arguments of browser_batch')
  expect(
    plainDecision({
      verb: 'Timed',
      models,
      decision: 'Writing the arguments of browser_batch: first word after 926 ms, whole answer in 2.1 s',
    }).text,
  ).toBe('deepseek-v4.1-flash-1214 wrote the arguments of browser_batch in 2.1 s')
  expect(
    plainDecision({ verb: 'Timed', decision: 'Writing the reply: first word after 1.1 s, whole answer in 4.5 s' }).text,
  ).toBe(
    'The chat model wrote the reply in 4.5 s', // an older chat does not say which model
  )
  expect(plainDecision({ decision: 'Chose to answer: typesafe/jev-1.16: answer 91% | 400 ms' }).text).toBe(
    'jev-1.16 chose to answer (91% sure) in 400 ms',
  )
  expect(decisionDetails({ decision: chose }).join('|')).toContain('odds  browser_batch 56%')
  expect(decisionDetails({ decision: chose }).join('|')).toContain('judged  done 8%')
  expect(decisionDetails({ decision: chose }).join('|')).not.toContain('by ')
})
