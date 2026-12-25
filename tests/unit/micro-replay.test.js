import { expect, test } from 'bun:test'
import { datasetOf, judge, replay, split, vectorOf } from '../../src/client/runtime/micro/replay.js'
import { rng } from '../../src/client/runtime/micro/rng.js'

/** Notes as the hub writes them: one row per cycle. `answerWhen` says what makes the decision model decide to answer. */
function notes(n, answerWhen, seed = 3) {
  const r = rng(seed)
  return Array.from({ length: n }, (_, i) => {
    const row = {
      k: 'cycle',
      t: i,
      step: r.int(8),
      done: r.int(8),
      lastOk: r.int(3) - 1,
      lastLen: r.int(300),
      outside: 0,
      repeats: r.int(5),
      auto: r.int(2),
      recalled: 0,
      depth: 0,
      firstOp: 0,
      ms: 400,
    }
    return { ...row, op: answerWhen(row, r) ? 1 : 0 }
  })
}

test('a note becomes a vector of 0..1 numbers, and only cycle notes count', () => {
  const v = vectorOf({
    step: 40,
    done: 2,
    lastOk: 1,
    lastLen: 900,
    outside: 1,
    repeats: 4,
    auto: 1,
    recalled: 0,
    depth: 2,
  })
  expect(v).toHaveLength(11)
  expect(v.every((x) => x >= 0 && x <= 1)).toBe(true)
  const d = datasetOf([
    { k: 'plan_reuse', t: 1, op: 1 },
    { k: 'cycle', t: 3, op: 1, step: 0, done: 0, lastOk: -1, lastLen: 0, repeats: 0 },
    { k: 'cycle', t: 2, op: 0, step: 0, done: 0, lastOk: -1, lastLen: 0, repeats: 0 },
  ])
  expect(d.map((x) => x.answer)).toEqual([false, true]) // oldest first
})

test('the data is split oldest, middle, newest, with no overlap', () => {
  const s = split(Array.from({ length: 100 }, (_, i) => i))
  expect([s.train.length, s.val.length, s.hold.length]).toEqual([60, 20, 20])
  expect(s.train.at(-1)).toBeLessThan(s.val[0])
  expect(s.val.at(-1)).toBeLessThan(s.hold[0])
})

test('an answer given too early costs far more than a question, and skipping a real answer saves one', () => {
  const rows = [
    { f: [], answer: true },
    { f: [], answer: false },
  ]
  expect(judge(rows, () => 0).cost).toBe(1) // ask both: one question each
  expect(judge(rows, () => 1).cost).toBe(5) // skip both: 0 for the right one, 10 for the wrong one, over two
  expect(judge(rows, () => 1).wrongSkipRate).toBe(0.5)
})

test('too few notes: it says so and does not guess', () => {
  expect(replay(notes(50, () => false))).toMatchObject({ enough: false, cycles: 50 })
})

test('when the decision model answers in a way the harness state predicts, a learned gate finds it, and is checked on the newest rows', () => {
  const rows = notes(900, (r, g) => r.lastOk === 1 && r.repeats >= 2 && r.done >= 3 && g.next() > 0.03)
  const r = replay(rows, { runs: 3, seed: 5, epochs: 60 })
  expect(r.enough).toBe(true)
  expect(r.newest['learned gate'].cost).toBeLessThan(r.newest['always ask'].cost)
  expect(r.newest['learned gate'].cost).toBeLessThan(r.newest['today (same result 4 times)'].cost)
  expect(r.callsSaved).toBeGreaterThan(0.02)
})

test('when what the decision model decides has nothing to do with the state, nothing ships', () => {
  const rows = notes(900, (_r, g) => g.next() < 0.3)
  const r = replay(rows, { runs: 3, seed: 5, epochs: 40 })
  expect(r.verdict.ship).toBe(false)
  expect(r.verdict.reasons.length).toBeGreaterThan(0)
})
