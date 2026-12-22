import { expect, test } from 'bun:test'
import { colAtX, isRtl, runsRtl, xOfCol } from '../../src/client/three/canvas/bidi.js'

test('the first letter with a direction decides', () => {
  expect(isRtl('Hello')).toBe(false)
  expect(isRtl('مرحبا بالعالم')).toBe(true)
  expect(isRtl('שלום')).toBe(true)
  expect(isRtl('اردو زبان')).toBe(true)
  expect(isRtl('123 — مرحبا')).toBe(true) // digits and marks have no direction: the Arabic word decides
  expect(isRtl('Hello مرحبا')).toBe(false) // English first
  expect(isRtl('')).toBe(false)
  expect(isRtl('12345')).toBe(false)
})

test('a list of runs takes the direction of its first letter', () => {
  expect(runsRtl([{ t: '**' }, { t: 'مرحبا', k: 'b' }, { t: ' hello' }])).toBe(true)
  expect(runsRtl(['hello ', 'مرحبا'])).toBe(false)
})

test('columns count from the right in a right-to-left line, and back again', () => {
  const m = (t) => t.length * 10
  expect(xOfCol('abcd', 2, 100, 200, false, m)).toBe(120)
  expect(xOfCol('abcd', 2, 100, 200, true, m)).toBe(280)
  expect(colAtX('abcd', 280, 100, 200, true, m)).toBe(2)
  expect(colAtX('abcd', 121, 100, 200, false, m)).toBe(2)
  expect(colAtX('abcd', 0, 100, 200, true, m)).toBe(4) // left of a right-aligned line is its end
  expect(colAtX('abcd', 999, 100, 200, true, m)).toBe(0)
})
