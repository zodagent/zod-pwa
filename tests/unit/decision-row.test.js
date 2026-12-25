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
