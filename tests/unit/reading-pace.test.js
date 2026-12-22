import { expect, test } from 'bun:test'
import { paceStep, STREAM_CPS } from '../../src/shared/reading-pace.js'

test('the pace is three times reading speed: about 71 characters a second', () => {
  expect(STREAM_CPS).toBeCloseTo(71.4, 1)
})

test('a second of frames shows the same number of characters however the frames fall', () => {
  const run = (frames) => {
    let acc = 0
    let shown = 0
    for (let i = 0; i < frames; i++) {
      const s = paceStep(acc, 1 / frames)
      acc = s.acc
      shown += s.n
    }
    return shown
  }
  for (const frames of [10, 30, 60, 144]) expect(Math.abs(run(frames) - STREAM_CPS)).toBeLessThan(1.01)
})

test('nothing is shown when no time has passed, and a negative time never takes characters back', () => {
  expect(paceStep(0.4, 0)).toEqual({ n: 0, acc: 0.4 })
  expect(paceStep(0.4, -1).n).toBe(0)
})
