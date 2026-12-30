import { expect, test } from 'bun:test'
import { decisionArgs, modelsOf } from '../../src/client/runtime/browser-hub/decision-args.js'

test("a decision row carries the reply's model names", () => {
  const st = { models: modelsOf({ model: 'openrouter/free' }, { model: 'typesafe/jev-1.16' }) }
  expect(decisionArgs(st, 'x', 'Timed')).toEqual({
    decision: 'x',
    verb: 'Timed',
    models: { chat: 'openrouter/free', decision: 'typesafe/jev-1.16' },
  })
  expect(decisionArgs({}, 'y', '')).toEqual({ decision: 'y' })
})
