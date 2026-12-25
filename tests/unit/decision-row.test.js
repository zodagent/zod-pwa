import { expect, test } from 'bun:test'
import { decisionHead, parseDecision } from '../../src/client/three/canvas/decisionParse.js'

// the lines are the ones the live app wrote for a real run (a detailed task on the published page)
const CHOSE =
  'Chose memory_recall: typesafe/jev-1.16: earlier notes matter 84% · zod_status 92% · plan 8% · tools_search 0% | done 0% · needs person 11% · stuck 1% · needs memory 84% · 936 ms'

test('a "Chose" line is Zod chose <tool>, and opens into who decided, what, the odds, what it judged and the time', () => {
  expect(decisionHead({ decision: CHOSE })).toEqual({ verb: 'Zod chose', subj: 'memory_recall' })
  const rows = Object.fromEntries(parseDecision(CHOSE))
  expect(rows.by).toBe("Zod's decision model typesafe/jev-1.16")
  expect(rows.chose).toBe('memory_recall')
  expect(rows.odds).toContain('zod_status 92%')
  expect(rows.judged).toContain('stuck 1%')
  expect(rows.judged).not.toContain('936')
  expect(rows.took).toBe('936 ms')
})

test('the other lines keep their own verb, in Zod\'s voice, and a plain "what" row', () => {
  expect(
    decisionHead({ verb: 'Consulted', decision: 'Consulting the chat model for the arguments of models_list' }),
  ).toEqual({
    verb: 'Zod consulted',
    subj: 'Consulting the chat model for the arguments of models_list',
  })
  expect(
    decisionHead({ verb: 'Pinned', decision: 'x/y:free answered: keeping it for the rest of this run' }).verb,
  ).toBe('Zod pinned')
  expect(decisionHead({ decision: 'Chose to answer: typesafe/jev-1.16: a 1%' })).toEqual({
    verb: 'Zod chose',
    subj: 'answer',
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

test('the local network has its own row: Local model, its choice, margin, whether it acted, and its time', () => {
  const line = 'Local model: continue | margin 2.32 | watching: the decision model decides | 0.3 ms'
  expect(decisionHead({ decision: line, local: 1, verb: '' })).toEqual({
    verb: 'Local model',
    subj: 'continue',
    local: true,
  })
  const rows = Object.fromEntries(parseDecision(line))
  expect(rows.by).toBe('Local model, on this device')
  expect(rows.chose).toBe('continue')
  expect(rows.margin).toBe('2.32')
  expect(rows.status).toContain('watching')
  expect(rows.took).toBe('0.3 ms')
  expect(decisionHead({ decision: CHOSE }).local).toBeUndefined() // the API decision model keeps its own look
})
