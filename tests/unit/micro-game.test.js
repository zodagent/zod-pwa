import { describe, expect, test } from 'bun:test'
import {
  A,
  ACTIONS,
  decode,
  FAMILIES,
  gameWorld,
  legalMask,
  llmOwnsLoop,
  PARAMS,
  policyFrom,
  randomLegal,
  runGame,
  teacher,
} from '../../src/client/runtime/micro/game.js'
import { imitate } from '../../src/client/runtime/micro/game-learn.js'
import { evaluate, train } from '../../src/client/runtime/micro/train.js'

const play = (decide, n = 60, family) => evaluate(gameWorld('play'), decide, 1000, n, { family })

describe('harness game', () => {
  test('the policy is tiny and the vocabulary is fixed', () => {
    expect(PARAMS).toBeLessThanOrEqual(1000)
    expect(ACTIONS.length).toBe(12)
    expect(ACTIONS[A.finish]).toBe('finish')
  })

  test('a seed replays exactly', () => {
    const t = (f, i) => teacher(f, i.legal)
    expect(runGame(41, t, { family: 'recovery' })).toEqual(runGame(41, t, { family: 'recovery' }))
  })

  test('the reference controller solves every family, and beats the large model owning the loop', () => {
    const t = (f, i) => teacher(f, i.legal)
    for (const family of FAMILIES) expect(play(t, 60, family).success).toBe(1)
    expect(play(t).reward).toBeGreaterThan(play(llmOwnsLoop).reward)
    expect(play(t).reward).toBeGreaterThan(play(randomLegal(5)).reward)
  })

  test('the authority refuses an illegal order and a finish that the verifier rejects', () => {
    // Always finish: never verified, so the verifier refuses it every step and the run never ends well.
    const r = runGame(7, () => A.finish)
    expect(r.success).toBe(false)
    expect(r.refusals).toBeGreaterThan(30)
    // Retry with no failure to retry is illegal.
    const r2 = runGame(7, () => A.retry)
    expect(r2.refusals).toBe(r2.steps)
  })

  test('the legal mask follows the state', () => {
    const seen = []
    runGame(
      3,
      (f, { legal }) => {
        seen.push(legal)
        return teacher(f, legal)
      },
      { family: 'skill' },
    )
    expect(seen[0][A.invoke_skill]).toBe(true)
    expect(seen[0][A.retry]).toBe(false)
    expect(legalMask).toBeTypeOf('function')
  })

  test('decode gives CHOICE, a ranking of legal operations, and NULL when unsure', () => {
    const scores = Float64Array.from({ length: 12 }, (_, i) => (i === 7 ? 5 : i === 0 ? 4.9 : 0))
    const legal = new Array(12).fill(true)
    legal[A.verify] = false
    const choice = decode(scores, legal)
    expect(choice.type).toBe('CHOICE')
    expect(choice.action).toBe(A.continue)
    expect(choice.ranking).not.toContain(A.verify)
    expect(decode(scores, new Array(12).fill(true), 1).type).toBe('NULL')
    expect(decode(scores, new Array(12).fill(true), 1).action).toBe(A.wait)
  })

  test('imitation raises agreement with the teacher well above the start', () => {
    const before = evaluate(gameWorld('imitate'), policyFrom(new Float64Array(PARAMS)), 1000, 40).score
    const { weights } = train({
      world: gameWorld('imitate'),
      seed: 7,
      generations: 120,
      pop: 48,
      episodes: 16,
      sigma: 0.2,
    })
    const after = evaluate(gameWorld('imitate'), policyFrom(weights), 1000, 40).score
    expect(after).toBeGreaterThan(before + 0.2)
  })

  test('gradient imitation with DAgger learns the reference controller, on seeds it never trained on', () => {
    const weights = imitate({ seed: 7, rounds: 6, perRound: 100, steps: 200 })
    expect(weights.length).toBe(PARAMS)
    const learned = policyFrom(weights)
    for (const family of FAMILIES) expect(play(learned, 200, family).success).toBeGreaterThanOrEqual(0.98)
    expect(evaluate(gameWorld('imitate'), learned, 1000, 60).score).toBeGreaterThan(0.97)
  }, 60000)
})
