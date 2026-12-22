import { expect, test } from 'bun:test'
import { computeNextRun, scheduleSummary } from '../../src/shared/schedule.js'

test('a weekdays schedule runs Monday to Friday and skips the weekend', () => {
  const real = Date.now
  try {
    // Friday 2026-10-23 at 10:00, after the 08:00 slot: the next run is Monday 26th at 08:00
    Date.now = () => new Date(2026, 9, 23, 10, 0, 0).getTime()
    const next = new Date(computeNextRun({ mode: 'weekdays', time: '08:00' }))
    expect([next.getDate(), next.getHours(), next.getDay()]).toEqual([26, 8, 1])
    // Wednesday 2026-10-21 at 07:00: still today
    Date.now = () => new Date(2026, 9, 21, 7, 0, 0).getTime()
    expect(new Date(computeNextRun({ mode: 'weekdays', time: '08:00' })).getDate()).toBe(21)
  } finally {
    Date.now = real
  }
  expect(scheduleSummary({ mode: 'weekdays', time: '08:00' })).toBe('Weekdays at 08:00')
})
