import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setupText } from '../../extension/chrome/agent-setup.js'

// The text another agent gets from the popup's copy button: everything it names must really exist in the bridge it tells the agent to run
const bridge = readFileSync(join(import.meta.dir, '../../extension/bridge/zod-browser-bridge.mjs'), 'utf8')
const text = setupText({ version: '9.9.9' })

test('it names the extension version and the two ways to connect', () => {
  expect(text).toContain('version 9.9.9')
  expect(text).toContain('bun <BRIDGE> --install')
  expect(text).toContain('"command": "bun"')
  expect(bridge).toContain("'--install'") // the flag it tells Claude Code users to pass is the bridge's own
  expect(text).toContain('extension/bridge/zod-browser-bridge.mjs')
  expect(text).toContain('bridge/ folder inside this extension')
})

test('every tool it tells the agent to call is a tool the bridge serves', () => {
  const served = new Set([...bridge.matchAll(/'(browser_[a-z_]+)'/g)].map((m) => m[1]))
  const named = new Set([...text.matchAll(/\b(browser_[a-z_]+)\b/g)].map((m) => m[1]))
  expect(named.size).toBeGreaterThan(8)
  for (const n of named) expect(served.has(n)).toBe(true)
})

test('the options it describes exist: foreground on open, and the yours mark on tabs', () => {
  expect(bridge).toContain('foreground:b?')
  const background = readFileSync(join(import.meta.dir, '../../extension/chrome/background.js'), 'utf8')
  expect(background).toContain('yours: true')
  expect(text).toContain('foreground: true')
  expect(text).toContain('yours: true')
})
