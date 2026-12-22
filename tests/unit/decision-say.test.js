import { expect, test } from 'bun:test'
import { sayDecision } from '../../src/server/agent/decision-say.js'

test('a decision is a short line and a detail with its reason and who decided', () => {
  const a = sayDecision({
    tier: 'T1',
    op: 'construct',
    for: 'zod_setting',
    why: 'typesafe/jev-1.16: zod_setting 92%',
    confidence: 0.92,
  })
  expect(a.line).toBe('Chose to use zod_setting · 92%')
  expect(a.detail).toContain('Why: typesafe/jev-1.16: zod_setting 92%')
  expect(a.detail).toContain('Decided by: decision model · 92%')
  expect(sayDecision({ tier: 'T0', op: 'generate', role: 'answer' }).line).toBe('Chose to write the answer')
  expect(sayDecision({ tier: 'T0', op: 'finish' }).line).toBe('Chose to finish: the work is done')
  expect(sayDecision({ op: 'act', calls: ['a', 'b'] }).line).toBe('Chose to use a, b')
})

test('after a screen was shown and it worked, the answer is said without asking a writer model', async () => {
  const { decisionFromChoice } = await import('../../src/engine/policy/t1-decisions.js')
  const shown = [
    { kind: 'act', gist: 'zod_show {"screen":"settings"}' },
    { kind: 'result', gist: 'ok: {"blocks":1}' },
  ]
  expect(decisionFromChoice('answer', { history: shown, objective: 'show me settings' }, new Map())).toMatchObject({
    op: 'finish',
    say: 'Here it is.',
  })
  const failed = [shown[0], { kind: 'result', gist: 'failed: no such screen' }]
  expect(decisionFromChoice('answer', { history: failed, objective: 'x' }, new Map()).op).toBe('generate')
})
