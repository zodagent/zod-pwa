// What the agent is told it can call must be something it can call. The prompt, the routines that come with Zod and the routine ideas name calls as
// zod.<family>.<action>; every one of them must exist in the capability registry (a name that was removed or never existed made an agent answer "no
// routine zod_show" and a morning briefing fail every morning). One test reads all the places that name calls and checks each against the real registry.
import { beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let known
beforeAll(async () => {
  process.env.ZOD_DATA_DIR = join(mkdtempSync(join(tmpdir(), 'zod-harness-')), 'data')
  const { registry } = await import('../../src/server/capability/bridge.js')
  const { ensureCapabilities } = await import('../../src/server/schedules/capabilities.js')
  await ensureCapabilities()
  known = new Set(registry.list().map((c) => c.id))
})

const FILES = [
  'src/zod/ZOD.md',
  'src/zod/builtin-routines.js',
  'src/client/three/canvas/appCatalog.js',
  'src/server/agent/prompt-rules.js',
  'src/server/agent/show-tool.js',
  'src/server/agent/maintenance-tools.js',
]
// zod.help, zod.routines (folders), zod.mcp.<server>.<tool> and the like are not single registry ids
const SKIP = new Set(['help', 'mcp', 'call', 'save'])
// registered when a chat starts (the sub-agent and the model), not by the headless registry this test builds
const RUNTIME = new Set(['agent.run', 'agent.decide', 'model.ask', 'model.window'])
const refs = (text) => [...text.matchAll(/\bzod\.([a-z]+)\.([a-z_]+)\b/g)].map((m) => [m[1], m[2]])

test('every zod.<family>.<action> the prompt, the shipped routines and the ideas name is a real capability', () => {
  const missing = []
  for (const f of FILES) {
    const text = readFileSync(join(import.meta.dir, '../..', f), 'utf8')
    for (const [fam, act] of refs(text)) {
      if (SKIP.has(fam) || SKIP.has(act)) continue
      if (!known.has(`${fam}.${act}`) && !RUNTIME.has(`${fam}.${act}`)) missing.push(`${f}: zod.${fam}.${act}`)
    }
  }
  expect([...new Set(missing)]).toEqual([])
})

test('every tool name the descriptions send the agent to is a tool that exists', async () => {
  const { coreTools } = await import('../../src/server/agent/core-tools.js')
  const names = new Set(coreTools().map((t) => t.name))
  const bad = []
  for (const t of coreTools()) {
    for (const [, ref] of String(t.description || '').matchAll(
      /\b(zod_[a-z_]+|icm_[a-z_]+|routine_[a-z_]+|files_[a-z_]+|browser_[a-z_]+)\b/g,
    )) {
      if (!names.has(ref) && !ref.startsWith('browser_')) bad.push(`${t.name} mentions ${ref}`)
    }
  }
  expect(bad).toEqual([])
})

test('the connector tools every prompt names exist: list, add (the person always answers), switch, remove', async () => {
  const { coreTools } = await import('../../src/server/agent/core-tools.js')
  const { personOnly } = await import('../../src/shared/person-only.js')
  const { DECLARED_ALL } = await import('../../src/server/capability/declared.js')
  const names = new Set(coreTools().map((t) => t.name))
  for (const n of ['connector_list', 'connector_add_server', 'connector_enable', 'connector_remove']) {
    expect(names.has(n)).toBe(true)
    expect(DECLARED_ALL[n]).toBeTruthy()
  }
  expect(personOnly('connector_add_server', {})).toBe(true) // never skipped, not even in Auto mode
  expect(personOnly('connector_list', {})).toBe(false)
})

test('a connector can be added, switched off, listed and removed by name, and one with nothing to run is refused', async () => {
  const { connectorTools } = await import('../../src/server/connectors/manage-tools.js')
  const t = Object.fromEntries(connectorTools().map((x) => [x.name, x]))
  const out = async (name, args) => JSON.parse((await t[name].execute(args)).output[0].text)
  expect((await out('connector_add_server', { name: 'Nothing' })).error).toMatch(/command|url/)
  const added = await out('connector_add_server', { name: 'Harness Test', url: 'http://127.0.0.1:9/mcp' })
  expect(added.ok).toBe(true)
  expect((await out('connector_list', {})).connectors.some((c) => c.id === added.id)).toBe(true)
  expect((await out('connector_enable', { id: added.id, enabled: false })).enabled).toBe(false)
  expect((await out('connector_enable', { id: 'nobody', enabled: true })).error).toBeTruthy()
  expect((await out('connector_remove', { id: added.id })).ok).toBe(true)
  expect((await out('connector_list', {})).connectors.some((c) => c.id === added.id)).toBe(false)
})

test('a busy or rate-limited provider is tried again a couple of times before the turn gives up; a refused key or a long chat is not', async () => {
  const { pauseForRetry } = await import('../../src/server/agent/fallback.js')
  const quick = [1, 1]
  expect(await pauseForRetry('model_error: 429 rate limited upstream', 0, quick)).toBe(true)
  expect(await pauseForRetry('model_error: 503 overloaded', 1, quick)).toBe(true)
  expect(await pauseForRetry('model_error: 429 rate limited upstream', 2, quick)).toBe(false) // twice is enough
  expect(await pauseForRetry('model_error: 401 Incorrect API key', 0, quick)).toBe(false)
  expect(await pauseForRetry('this chat is longer than the context window', 0, quick)).toBe(false)
})
