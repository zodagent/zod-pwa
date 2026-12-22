import { expect, test } from 'bun:test'
import { PREAMBLE } from '../../../src/server/agent/agent-parts.js'
import { dropCapabilities, isRunning } from '../../../src/server/connectors/capabilities.js'

test('what the agent is told it can reach names flows exactly when they are running', () => {
  dropCapabilities()
  const text = PREAMBLE()
  expect(/\bflow\b/i.test(text)).toBe(isRunning('flows'))
  expect(text).toMatch(/What you can do right now/)
})

test('the parts that come with Zod count as running when they are loaded, so what they offer reaches the agent', async () => {
  const { startParts } = await import('../../../src/server/hub/host.js')
  await startParts()
  dropCapabilities()
  expect(isRunning('schedules')).toBe(true)
  const text = PREAMBLE()
  expect(text).toMatch(/What you can do right now/)
  expect(text).not.toMatch(/Rules:/)
})
