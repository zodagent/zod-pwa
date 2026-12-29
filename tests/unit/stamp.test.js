import { expect, test } from 'bun:test'
import { shortModel, stampOf } from '../../src/client/three/canvas/stamp.js'

test('the model is shown without its provider', () => {
  expect(shortModel('deepseek/deepseek-v4.1-flash-1214')).toBe('deepseek-v4.1-flash-1214')
  expect(shortModel('anthropic/claude-sonnet-5-5')).toBe('claude-sonnet-5-5')
  expect(shortModel('gpt-4o')).toBe('gpt-4o')
  expect(shortModel('openrouter/free')).toBe('openrouter/free') // "free" alone says nothing
  expect(shortModel('')).toBe('')
  expect(shortModel(undefined)).toBe('')
})

test('a message is stamped with the time, and with the date when it was not today', () => {
  const now = new Date(2026, 11, 29, 20, 0).getTime()
  expect(stampOf(new Date(2026, 11, 29, 19, 33).getTime(), now)).toMatch(/7:33/)
  expect(stampOf(new Date(2026, 11, 29, 19, 33).getTime(), now)).not.toContain('·')
  expect(stampOf(new Date(2026, 11, 28, 19, 33).getTime(), now)).toMatch(/Dec 28 · .*7:33/)
  expect(stampOf(new Date(2025, 11, 28, 19, 33).getTime(), now)).toContain('2025')
  expect(stampOf(0, now)).toBe('')
})
