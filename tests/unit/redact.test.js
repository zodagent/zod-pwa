import { describe, expect, test } from 'bun:test'
import { redact } from '../../src/server/core/redact.js'

describe('keys and tokens never reach a log', () => {
  test('provider keys, bearer tokens and secret-named fields are masked', () => {
    const key = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789'
    expect(redact(`calling with ${key}`)).not.toContain('abcdefghij')
    expect(redact('Authorization: Bearer abcdefghijklmnop1234567890')).toBe('Authorization: Bearer •••')
    expect(redact('{"apiKey":"supersecretvalue123","name":"x"}')).toBe('{"apiKey":"•••","name":"x"}')
    expect(redact('https://x.test/cb?token=abc123456789&a=1')).toBe('https://x.test/cb?token=•••&a=1')
    expect(redact('ghp_abcdefghijklmnopqrstuvwxyz0123')).toBe('ghp_•••')
    expect(redact('password: hunter2hunter2')).toBe('password: •••')
  })
  test('ordinary text and non-strings are left alone', () => {
    expect(redact('run finished in 1.2s')).toBe('run finished in 1.2s')
    expect(redact('the token budget is large')).toBe('the token budget is large')
    expect(redact(42)).toBe(42)
  })
})
