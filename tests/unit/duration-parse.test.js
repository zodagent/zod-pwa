import { describe, expect, test } from 'bun:test'
import { parseDuration } from '../../src/shared/text/duration-parse.js'

describe('parseDuration', () => {
  test('digits with a unit word', () => {
    expect(parseDuration('set a timer for 5 minutes').seconds).toBe(300)
    expect(parseDuration('ping me in 90 seconds').seconds).toBe(90)
    expect(parseDuration('wait 1.5 hours').seconds).toBe(5400)
  })
  test('word numbers, the gap the old digit-only regex missed', () => {
    expect(parseDuration('set a timer for ten minutes').seconds).toBe(600)
    expect(parseDuration('remind me in ninety seconds').seconds).toBe(90)
    expect(parseDuration('remind me in twenty five minutes').seconds).toBe(1500)
  })
  test('implicit "a"/"an" and "half"', () => {
    expect(parseDuration('remind me in an hour').seconds).toBe(3600)
    expect(parseDuration('wait a minute').seconds).toBe(60)
    expect(parseDuration('set a timer for half an hour').seconds).toBe(1800)
  })
  test('no duration in the text', () => {
    expect(parseDuration('close the tab')).toBeNull()
  })
})
