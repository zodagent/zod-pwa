import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Every chat is its own agent in the browser: its commands carry its name, and the welcome carries the extension version the app has
const dir = mkdtempSync(join(tmpdir(), 'zod-browser-agents-'))
const was = { ZOD_DATA_DIR: process.env.ZOD_DATA_DIR, ZOD_CONFIG_DIR: process.env.ZOD_CONFIG_DIR }
let B
let A
let EXT
beforeAll(async () => {
  process.env.ZOD_DATA_DIR = join(dir, 'data')
  process.env.ZOD_CONFIG_DIR = join(dir, 'config')
  const db = await import('../../src/server/core/settings.js')
  db.updateSettings(() => ({ browserControl: true }))
  B = await import('../../src/server/agent/browser.js')
  EXT = await import('../../src/server/agent/extension-pack.js')
  A = await import('../../src/server/agent/browser-agents.js')
})
afterAll(() => {
  for (const [k, v] of Object.entries(was)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  rmSync(dir, { recursive: true, force: true })
})

const fakeBrowser = (version = EXT?.EXTENSION_VERSION) => {
  const sent = []
  const ws = { send: (t) => sent.push(JSON.parse(t)), close() {} }
  B.attach(ws)
  B.onMessage(ws, JSON.stringify({ type: 'hello', name: 'Chrome', version }))
  return { ws, sent }
}

test('the welcome tells the extension which version of itself this app carries', () => {
  const { ws, sent } = fakeBrowser()
  expect(sent[0]).toMatchObject({ type: 'welcome', server: 'zod', extension: EXT.EXTENSION_VERSION })
  B.detach(ws) // the next test has the only browser
  expect(EXT.EXTENSION_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
})

test('a command sent inside a chat carries that chat as its agent; one outside any chat carries none', async () => {
  const { ws, sent } = fakeBrowser()
  sent.length = 0
  const answer = (id, result) => B.onMessage(ws, JSON.stringify({ id, ok: true, result }))
  const a = A.agentScope.run('chat-a', () => B.call('tabs', {}, 2000))
  const b = A.agentScope.run('chat-b', () => B.call('tabs', {}, 2000))
  const plain = B.call('tabs', {}, 2000)
  expect(sent.map((m) => m.agent)).toEqual(['chat-a', 'chat-b', undefined])
  for (const m of sent) answer(m.id, [])
  await Promise.all([a, b, plain])
  B.detach(ws)
})

test('an extension that stays older is told to the person once; one that reloaded itself to the new version is not', async () => {
  const { readNotifications } = await import('../../src/server/core/notifications.js')
  expect(A.newer('1.14.0', '1.13.9')).toBe(true)
  expect(A.newer('1.14.0', '1.14.0')).toBe(false)
  expect(A.newer('1.9.0', '1.10.0')).toBe(false)
  A.noteOldExtension('0.9.0', () => '0.9.0', 5) // still old a moment later
  A.noteOldExtension('0.8.0', () => EXT.EXTENSION_VERSION, 5) // reloaded itself in the meantime
  A.noteOldExtension('0.9.0', () => '0.9.0', 5) // the same one again: not said twice
  A.noteOldExtension(EXT.EXTENSION_VERSION, () => EXT.EXTENSION_VERSION, 5) // up to date: nothing
  await new Promise((r) => setTimeout(r, 120))
  const said = readNotifications().filter((n) => /Zod Browser extension in Chrome is/.test(n.title))
  expect(said).toHaveLength(1)
  expect(said[0].title).toContain('0.9.0')
  expect(said[0].body).toMatch(/chrome:\/\/extensions/)
})

test('an older extension saying hello makes the app bring its own extension folder up to date', async () => {
  const { existsSync, readFileSync } = await import('node:fs')
  const dir = join(process.env.ZOD_DATA_DIR, 'browser-extension', 'zod-browser') // where the app keeps the folder Chrome loads
  expect(existsSync(join(dir, 'manifest.json'))).toBe(false) // nothing has written it yet
  const { ws } = fakeBrowser('1.11.0')
  expect(JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')).version).toBe(EXT.EXTENSION_VERSION)
  expect(existsSync(join(dir, 'bridge', 'zod-browser-bridge.mjs'))).toBe(true) // with the bridge for other agents
  B.detach(ws)
})

test('two copies of the extension in one Chrome are told once with their ids; the old-version note names the id', async () => {
  const { readNotifications } = await import('../../src/server/core/notifications.js')
  A.noteDuplicates([{ id: 'only', version: '1.14.0' }]) // one copy: nothing to say
  A.noteDuplicates([
    { id: 'aaaaaaaa', version: '1.14.0' },
    { id: 'bbbbbbbb', version: '1.0.0' },
  ])
  A.noteDuplicates([
    { id: 'bbbbbbbb', version: '1.0.0' },
    { id: 'aaaaaaaa', version: '1.14.0' },
  ]) // the same pair again: not said twice
  A.noteOldExtension('1.0.0', () => '1.0.0', 5, 'bbbbbbbb')
  await new Promise((r) => setTimeout(r, 120))
  const two = readNotifications().filter((n) => /Two copies of the Zod Browser extension/.test(n.title))
  expect(two).toHaveLength(1)
  expect(two[0].body).toContain('aaaaaaaa (1.14.0)')
  expect(two[0].body).toContain('bbbbbbbb (1.0.0)')
  const old = readNotifications().filter((n) => /extension in Chrome is 1\.0\.0/.test(n.title))
  expect(old[0].body).toContain('bbbbbbbb')
})
