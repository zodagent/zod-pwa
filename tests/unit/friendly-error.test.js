import { expect, test } from 'bun:test'
import { friendlyError } from '../../src/shared/friendly-error.js'

test('failures are one calm sentence, never raw JSON or a status code', () => {
  expect(friendlyError('model_error: 401: {"message":"Incorrect API key provided"}')).toContain('API key')
  expect(friendlyError('429: rate limit exceeded')).toContain('limiting requests')
  expect(friendlyError('503: {"message":"upstream overloaded"}')).toContain('busy')
  expect(friendlyError('fetch failed')).toContain('reach the model provider')
  expect(friendlyError('Interrupted')).toContain('Zod restarted')
  expect(friendlyError('')).toContain('Something went wrong')
  const odd = friendlyError('weird_error: {"message":"disk is full"}')
  expect(odd).toBe('disk is full')
  expect(odd).not.toContain('{')
})

test('an account out of credits is said plainly, not as a rate limit', () => {
  const say = friendlyError('model_error: HTTP 402: Insufficient credits')
  expect(say).toContain('out of credits')
  expect(say).not.toContain('limiting')
})
