import { expect, test } from 'bun:test'
import { decisionArgs, modelsOf } from '../../src/client/runtime/browser-hub/decision-args.js'
import { MAPPING_VERSION } from '../../src/client/runtime/browser-hub/policy-state.js'
import { UNIFIED_PACK } from '../../src/client/runtime/micro/unified-pack.js'

test("a decision row carries the reply's model names, and the network's own rows their weights version and mapping", () => {
  const st = { models: modelsOf({ model: 'openrouter/free' }, { model: 'typesafe/jev-1.16' }) }
  expect(decisionArgs(st, 'x', 'Timed', false)).toEqual({
    decision: 'x',
    verb: 'Timed',
    models: { chat: 'openrouter/free', decision: 'typesafe/jev-1.16' },
  })
  expect(decisionArgs({}, 'y', '', true)).toEqual({
    decision: 'y',
    local: 1,
    v: UNIFIED_PACK.v.slice(0, 8),
    map: MAPPING_VERSION,
  })
})
