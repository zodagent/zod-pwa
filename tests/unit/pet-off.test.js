import { expect, test } from 'bun:test'
import { changeable, setSetting } from '../../src/server/agent/zod-tools.js'
import { SETTINGS } from '../../src/shared/settings-catalog.js'

// Zorphy, the pet, is switched off for now: no setting for him in the catalog Settings and the agent work from
test('there is no setting for the pet: not in the catalog, not among what the agent may change', () => {
  expect(SETTINGS.some((s) => s.key === 'morph')).toBe(false)
  expect(changeable().some((s) => s.key === 'morph')).toBe(false)
  expect(setSetting('morph', 'on').error).toMatch(/no setting/)
})
