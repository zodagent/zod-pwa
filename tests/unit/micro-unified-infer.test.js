import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { rng } from '../../src/client/runtime/micro/rng.js'
import {
  FAMILIES as LAB_FAMILIES,
  SLOTS as LAB_SLOTS,
  OFFSET,
  OUT,
  unifiedPolicy,
} from '../../src/client/runtime/micro/unified.js'
import {
  createRunner,
  FAMILIES,
  PARAMS,
  SHAPE,
  SLOTS,
  STEP_ACTIONS,
} from '../../src/client/runtime/micro/unified-infer.js'
import { ACTIONS } from '../../src/client/runtime/micro/world.js'

const frozen = JSON.parse(readFileSync(new URL('../../research/ulp-baseline-2/network.json', import.meta.url), 'utf8'))

test('the running network has the same layout as the one that was trained', () => {
  expect([SLOTS, FAMILIES, SHAPE.outputs]).toEqual([LAB_SLOTS, LAB_FAMILIES, OUT])
  expect(SHAPE.inputs).toBe(LAB_SLOTS + LAB_FAMILIES)
  expect(PARAMS).toBe(frozen.weights.length)
  expect(STEP_ACTIONS).toEqual(ACTIONS)
  expect(OFFSET.decision).toBe(0)
})

test('it answers exactly what the lab version answers, for the frozen network and for random ones', () => {
  const r = rng(11)
  const nets = [
    Float64Array.from(frozen.weights),
    ...Array.from({ length: 3 }, () => Float64Array.from({ length: PARAMS }, () => r.gauss() * 0.4)),
  ]
  for (const w of nets) {
    const lab = unifiedPolicy(SHAPE, w)
    const run = createRunner(w)
    for (let i = 0; i < 300; i++) {
      const step = Array.from({ length: 12 }, () => r.next() * 1.4 - 0.2)
      const gate = Array.from({ length: 6 }, () => r.next())
      expect(run.step(step).best).toBe(lab.decision(step))
      expect(run.gate(gate).best).toBe(lab.gate(gate))
    }
  }
})

test('it reports how far the best answer is ahead, and refuses weights of the wrong size', () => {
  const run = createRunner(Float64Array.from(frozen.weights))
  const a = run.step(Array(12).fill(0.3))
  expect(a.scores).toHaveLength(STEP_ACTIONS.length)
  expect(a.margin).toBeGreaterThanOrEqual(0)
  expect(a.scores[a.best]).toBe(Math.max(...a.scores))
  expect(() => createRunner([1, 2, 3])).toThrow()
})
