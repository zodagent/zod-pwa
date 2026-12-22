import { expect, test } from 'bun:test'
import { activeDays, computeNextRun, modeForDays, scheduleSummary } from '../../src/shared/schedule.js'

test('daily, weekdays and weekly are one thing: a time on some days', () => {
  expect(activeDays({ mode: 'daily' })).toEqual([0, 1, 2, 3, 4, 5, 6])
  expect(activeDays({ mode: 'weekdays' })).toEqual([1, 2, 3, 4, 5])
  expect(activeDays({ mode: 'weekly', days: [5, 1, 1] })).toEqual([1, 5])
  expect(activeDays({ mode: 'weekly', weekday: 3 })).toEqual([3]) // a record from before keeps its single day
  expect(activeDays({ mode: 'interval' })).toBeNull()
})

test('a set of days is stored as the mode that names it', () => {
  expect(modeForDays([0, 1, 2, 3, 4, 5, 6])).toBe('daily')
  expect(modeForDays([5, 4, 3, 2, 1])).toBe('weekdays')
  expect(modeForDays([1, 3])).toBe('weekly')
})

test('the next run lands on a chosen day', () => {
  for (const mode of ['weekly']) {
    const next = new Date(computeNextRun({ mode, days: [2, 4], time: '08:00' }))
    expect([2, 4]).toContain(next.getDay())
    expect(next.getHours()).toBe(8)
  }
})

test('several days read as a list', () => {
  expect(scheduleSummary({ mode: 'weekly', days: [1, 3, 5], time: '07:30' })).toBe('Mon, Wed, Fri at 07:30')
  expect(scheduleSummary({ mode: 'weekly', weekday: 5, time: '16:00' })).toBe('Friday at 16:00')
})
