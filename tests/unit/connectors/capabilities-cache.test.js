import { expect, test } from 'bun:test'
import { capabilities, dropCapabilities } from '../../../src/server/connectors/capabilities.js'

test('what Zod can do is read once for a moment, and again the instant something drops it', () => {
  dropCapabilities()
  const first = capabilities()
  expect(capabilities()).toBe(first) // kept
  dropCapabilities()
  const second = capabilities()
  expect(second).not.toBe(first) // read afresh
  expect(second.on.map((c) => c.id).sort()).toEqual(first.on.map((c) => c.id).sort())
})
