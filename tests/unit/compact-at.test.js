import { expect, test } from 'bun:test'
import { compactDue, compactPercent } from '../../src/client/three/canvas/compactAt.js'

test('the older named choices keep their meaning until the slider is moved', () => {
  expect(['Auto', 'Early', 'Late', 'Off', 'junk'].map((o) => compactPercent(null, o))).toEqual([80, 60, 90, 100, 80])
  expect(compactPercent(72, 'Off')).toBe(72)
  expect(compactPercent(3, 'Auto')).toBe(50)
})

test('a chat is due at the set share, and never at Off', () => {
  expect(compactDue(80, 0.8)).toBe(true)
  expect(compactDue(80, 0.79)).toBe(false)
  expect(compactDue(100, 1.4)).toBe(false)
})
