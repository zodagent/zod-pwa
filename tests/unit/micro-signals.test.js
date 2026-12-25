import { expect, test } from 'bun:test'
import { SCHEMAS } from '../../src/client/runtime/micro/session.js'
import { hintList, inputLevel, readingFrom, routineTiming, UNIT } from '../../src/client/runtime/micro/signals.js'

const NOW = 1_700_000_000_000
const base = {
  now: NOW,
  events: 0,
  lastInputAt: NOW - 120_000,
  runStartAt: 0,
  visible: true,
  running: 0,
  routines: [],
  battery: null,
  longTaskFraction: 0,
  providers: false,
  openedAt: NOW - 600_000,
}

test('input is counted on a log scale: one event is one, a burst of typing is several, never more than eight', () => {
  expect([0, 1, 3, 31, 255, 100000].map(inputLevel)).toEqual([0, 1, 2, 5, 8, 8])
})

test('a routine due soon is "due"; one that fell due a few minutes ago is "pending"; off, far and unknown ones are neither', () => {
  const r = (on, ms) => ({ on, nextRunAt: ms })
  const t = routineTiming(
    [
      r(true, NOW + 3 * UNIT),
      r(true, NOW + 90 * UNIT),
      r(true, NOW - 5 * UNIT),
      r(true, NOW - 100 * UNIT),
      r(false, NOW + UNIT),
      r(true, 'soon'),
    ],
    NOW,
  )
  expect(t.due).toBeCloseTo(3, 5)
  expect(t.pending).toBe(1)
  expect(routineTiming([], NOW)).toEqual({ due: 99, pending: 0 })
  expect(routineTiming([{ on: true, nextRunAt: new Date(NOW + 2 * UNIT).toISOString() }], NOW).due).toBeCloseTo(2, 5)
  expect(routineTiming([{ on: true, nextRunAt: (NOW + 4 * UNIT) / 1000 }], NOW).due).toBeCloseTo(4, 5) // seconds are understood too
})

test('a reading has every field the reflex schemas read, in the units they were trained on', () => {
  const q = readingFrom({
    ...base,
    events: 31,
    lastInputAt: NOW - 1000,
    routines: [{ on: true, nextRunAt: NOW - 3 * UNIT }],
    providers: true,
    battery: 0.5,
  })
  for (const [name, s] of Object.entries(SCHEMAS)) {
    const x = s.from(q)
    expect(x).toHaveLength(s.inputs.length)
    expect(x.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)).toBe(true) // inputs the network was trained on live in 0..1
    expect(name).toBeTruthy()
  }
  expect(q).toMatchObject({ inputs: 5, pendingRoutines: 1, providers: 1, battery: 0.5, unfinished: 0 })
  expect(readingFrom(base).battery).toBe(1) // no battery to read: full, not a guess of low
  expect(readingFrom({ ...base, longTaskFraction: 0.5 }).cpu).toBe(1)
})

test('the composer shows each real message between the stock hints, and only the stock ones when there is none', () => {
  expect(hintList([], ['a', 'b'])).toEqual(['a', 'b'])
  expect(hintList(['2 routines pending.'], ['a', 'b'])).toEqual([
    '2 routines pending.',
    'a',
    '2 routines pending.',
    'b',
  ])
})
