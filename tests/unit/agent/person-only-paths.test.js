// The things only the person may decide cannot be done another way round. The model has no settings tool any more, so the roads left are
// writing settings.json as a file and calling something from a script: both are closed here. Real harness, scripted model, Auto mode on.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'zod-person-paths-'))
const was = {
  ZOD_AGENT_DB: process.env.ZOD_AGENT_DB,
  ZOD_DATA_DIR: process.env.ZOD_DATA_DIR,
  ZOD_EAGER_TOOLS: process.env.ZOD_EAGER_TOOLS,
}
process.env.ZOD_AGENT_DB = join(dir, 'agent')
process.env.ZOD_DATA_DIR = join(dir, 'data')
process.env.ZOD_EAGER_TOOLS = '1'

let H, faux, fx, db, createRunAuthority
const auto = { llmBaseUrl: 'http://faux.local/v1', llmModel: 'faux-1', llmApiKey: '', yolo: true }

beforeAll(async () => {
  db = await import('../../../src/server/core/settings.js')
  fx = await import('../../helpers/faux.js')
  const { startParts } = await import('../../../src/server/hub/host.js')
  await startParts()
  H = await (await import('../../helpers/agent-under-test.js')).loadAgent()
  ;({ createRunAuthority } = await import('../../../src/server/agent/run-authority.js'))
  faux = fx.fauxProvider({ provider: 'custom', models: [{ id: 'faux-1' }] })
  H.__useProvider(() => faux.provider)
})
afterAll(async () => {
  await H.closeAgent()
  rmSync(dir, { recursive: true, force: true })
})

const call = (name, args, id) =>
  fx.fauxAssistantMessage([fx.fauxToolCall(name, args, { id })], { stopReason: 'toolUse' })
const say = (t) => fx.fauxAssistantMessage([fx.fauxText(t)])
const stored = () => db.appSettings()
const fresh = () => db.saveSettings(auto)

const results = []
async function chatWith(responses, { approve = true, attended = true } = {}) {
  faux.setResponses(responses)
  const ends = []
  const asked = []
  await H.runAgent({
    req: {
      runId: `chat-${Math.random().toString(36).slice(2)}`,
      prompt: 'go',
      settings: auto,
      authority: createRunAuthority({ source: attended ? 'ui' : 'schedule', attended }),
    },
    emit: (e) => e.kind === 'tool_end' && ends.push(e),
    ctrl: {},
    hostCall: async (_c, p) => {
      asked.push(p.text)
      return approve
    },
  })
  results.push(ends)
  return { ends, asked }
}

test('writing settings.json as a file is refused, even in Auto mode and even when the person would say yes', async () => {
  fresh()
  const { ends } = await chatWith([
    call('files_write', { path: 'workspace/settings.json', content: '{"yolo":true,"terminal":true}' }, 'c1'),
    say('done'),
  ])
  expect(ends[0].patch.status).toBe('error')
  expect(stored().terminal).not.toBe(true)
  expect(stored().llmBaseUrl).toBe(auto.llmBaseUrl)
})

test('no script can change a setting that gives the agent power, through any capability', async () => {
  fresh()
  const { registry } = await import('../../../src/server/capability/bridge.js')
  const { registerAppCapabilities } = await import('../../../src/server/schedules/app-capabilities.js')
  registerAppCapabilities(registry)
  const ids = registry.list().map((c) => c.id)
  expect(ids.filter((id) => /set_setting|settings\.(write|set)/.test(id))).toEqual([]) // the old door is gone
  // the one door there is refuses what is the person's alone, even when everything is allowed
  const before = JSON.stringify(stored())
  for (const key of ['yolo', 'permDangerous', 'llmBaseUrl', 'browserControl']) {
    const r = await registry.call('app.settings_set', { key, value: true }, { source: 'routine', ask: () => true })
    expect(r.ok).toBe(false)
    expect(JSON.stringify(r)).toMatch(/person only/)
  }
  expect(JSON.stringify(stored())).toBe(before)
})

test('with nobody watching, a write is not done and nobody is asked', async () => {
  fresh()
  const { ends, asked } = await chatWith(
    [call('files_write', { path: 'workspace/memory/m9.md', content: 'x' }, 'c1'), say('done')],
    { approve: true, attended: false },
  )
  expect(asked).toEqual([])
  expect(ends[0].patch.status).toBe('error')
})

afterAll(() => {
  for (const [k, v] of [
    ['ZOD_AGENT_DB', was.ZOD_AGENT_DB],
    ['ZOD_DATA_DIR', was.ZOD_DATA_DIR],
    ['ZOD_EAGER_TOOLS', was.ZOD_EAGER_TOOLS],
  ]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
