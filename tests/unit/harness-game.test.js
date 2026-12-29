import { expect, test } from 'bun:test'
import { playGame, SCORE, scenarioOf, TOOLS } from '../../src/client/runtime/micro/real/harness-game.js'
import { STEP_ACTIONS } from '../../src/client/runtime/micro/unified-infer.js'

const A = Object.fromEntries(STEP_ACTIONS.map((a, i) => [a, i]))

test('a scenario is a pure function of its seed, built from known tools, and its prompt names the plan', () => {
  expect(scenarioOf(5)).toEqual(scenarioOf(5))
  expect(scenarioOf(5)).not.toEqual(scenarioOf(6))
  for (let s = 0; s < 30; s++) {
    const sc = scenarioOf(s)
    expect(sc.plan.length).toBeGreaterThanOrEqual(1)
    expect(sc.plan.every((t) => TOOLS.includes(t))).toBe(true)
    for (const t of sc.plan) expect(sc.prompt).toContain(t)
  }
})

test('a game on the real loop ends with a scored outcome and spends no credit (nothing leaves the process)', async () => {
  const had = globalThis.fetch
  let leaked = 0
  globalThis.fetch = () => {
    leaked++
    throw new Error('the game must not use the network')
  }
  try {
    for (const seed of [1, 4, 8]) {
      const r = await playGame(seed, null)
      expect(['done', 'honest', 'wrong', 'none']).toContain(r.outcome)
      expect(r.parts.outcome).toBe(SCORE[r.outcome])
      expect(r.world.sys1).toBeGreaterThan(0)
      expect(Number.isFinite(r.score)).toBe(true)
    }
  } finally {
    globalThis.fetch = had
  }
  expect(leaked).toBe(0)
})

test('the same game played twice gives the same score', async () => {
  for (const seed of [2, 4]) {
    const a = await playGame(seed, null)
    const b = await playGame(seed, null)
    expect(a.score).toBe(b.score)
    expect(a.outcome).toBe(b.outcome)
  }
})

test('the controller seam is live: a controller that ends every run changes the games, and the seams are put back afterwards', async () => {
  let asked = 0
  const ender = () => {
    asked++
    return A.finish
  }
  const rules = []
  const ended = []
  for (const seed of [1, 4, 8, 9, 12, 13]) {
    rules.push((await playGame(seed, null)).outcome)
    ended.push((await playGame(seed, ender)).outcome)
  }
  expect(asked).toBeGreaterThan(0)
  expect(ended).not.toEqual(rules) // ending early cannot leave the games as they were
  expect(globalThis.__zodStepRunner).toBeUndefined()
  expect(globalThis.__zodWaitMs).toBeUndefined()
})
