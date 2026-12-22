import { expect, test } from 'bun:test'
import { assertNoCredentials } from '../../src/server/backup/state.js'

test('a public demo key in a fetched URL is not a credential, a real-looking one still is', () => {
  expect(() =>
    assertNoCredentials({ records: [{ text: 'GET https://newsdata.io/api/1/latest?apikey=demo1234567890abcd&q=x' }] }),
  ).not.toThrow()
  expect(() => assertNoCredentials({ text: 'api_key = YOUR_API_KEY_GOES_HERE' })).not.toThrow()
  expect(() => assertNoCredentials({ text: 'https://x.io/v1?apikey=pub_8f3a9c27d41b55e0' })).toThrow(
    'prohibited credential',
  )
  expect(() => assertNoCredentials({ text: `key sk-${'a1'.repeat(12)}` })).toThrow('prohibited credential')
})

test('the refusal says where it was, never the value', () => {
  let message = ''
  try {
    assertNoCredentials({ durable: { main: [{ text: 'password: hunter2hunter2' }] } }, 'the backup')
  } catch (e) {
    message = e.message
  }
  expect(message).toContain('the backup refused')
  expect(message).toContain('main.0.text')
  expect(message).not.toContain('hunter2')
  expect(() => assertNoCredentials({ files: { apiKey: 'x' } }, 'the backup')).toThrow(
    'credential field (the backup.files.apiKey)',
  )
})

test('a code reference to a secret-named field is not a credential; a real value still is', () => {
  // a chat that printed its own source: "secret: cap.secret" is a property read, not a key
  expect(() => assertNoCredentials({ durable: { files: { 'chats/x.md': 'cap.secret' } } }, 'the backup'))
  expect(() => assertNoCredentials({ text: 'secret: cap.secret' })).not.toThrow()
  expect(() => assertNoCredentials({ text: 'apiKey: config.apiKey' })).not.toThrow()
  expect(() => assertNoCredentials({ text: 'password: process.env.PASSWORD' })).not.toThrow()
  expect(() => assertNoCredentials({ text: 'password: hunter2hunter2' })).toThrow('prohibited credential')
  expect(() => assertNoCredentials({ text: 'api_key = "abcd1234efgh5678"' })).toThrow('prohibited credential')
})
