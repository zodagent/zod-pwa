// A change the model makes asks the person first: files_write and terminal_run show an Allow / Deny card, a no leaves everything as it was, a
// yes lets that call make the change. Real harness, scripted model, Ask mode (not Auto).
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'zod-write-approval-'))
const was = {
  ZOD_AGENT_DB: process.env.ZOD_AGENT_DB,
  ZOD_DATA_DIR: process.env.ZOD_DATA_DIR,
  ZOD_EAGER_TOOLS: process.env.ZOD_EAGER_TOOLS,
}
process.env.ZOD_AGENT_DB = join(dir, 'agent')
process.env.ZOD_DATA_DIR = join(dir, 'data')
process.env.ZOD_EAGER_TOOLS = '1'

let H, faux, fx, createRunAuthority
const auto = { llmBaseUrl: 'http://faux.local/v1', llmModel: 'faux-1', llmApiKey: '', yolo: false }

beforeAll(async () => {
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

async function chat(responses, approve) {
  faux.setResponses(responses)
  const ends = []
  const asked = []
  await H.runAgent({
    req: {
      runId: `chat-${Math.random().toString(36).slice(2)}`,
      prompt: 'go',
      settings: auto,
      authority: createRunAuthority({ source: 'ui', attended: true }),
    },
    emit: (e) => e.kind === 'tool_end' && ends.push(e),
    ctrl: {},
    hostCall: async (_c, p) => {
      asked.push(p.text)
      return approve
    },
  })
  return { ends, asked }
}
const file = (rel) => join(dir, 'data', rel)

test('files_write asks, and a no leaves the file unwritten', async () => {
  const r = await chat(
    [call('files_write', { path: 'workspace/memory/m1.md', content: 'one' }, 'c1'), say('ok')],
    false,
  )
  expect(r.asked.length).toBe(1)
  expect(r.asked[0]).toContain('Write the file workspace/memory/m1.md')
  expect(r.ends[0].patch.status).toBe('error')
  expect(existsSync(file('workspace/memory/m1.md'))).toBe(false)
})

test('a yes from the person lets the same call write it', async () => {
  const r = await chat([call('files_write', { path: 'workspace/memory/m2.md', content: 'two' }, 'c1'), say('ok')], true)
  expect(r.asked.length).toBe(1)
  expect(r.ends[0].patch.status).toBe('success')
  expect(readFileSync(file('workspace/memory/m2.md'), 'utf8')).toBe('two')
})

test('reading asks nobody', async () => {
  const r = await chat([call('files_list', { path: 'workspace' }, 'c1'), say('ok')], false)
  expect(r.asked).toEqual([])
  expect(r.ends[0].patch.status).toBe('success')
})

test('a command that changes things asks, and a no runs nothing; one that only looks asks nobody', async () => {
  const no = await chat([call('terminal_run', { command: 'touch made-by-test.txt' }, 'c1'), say('ok')], false)
  expect(no.asked.length).toBe(1)
  expect(no.ends[0].patch.status).toBe('error')
  const look = await chat([call('terminal_run', { command: 'echo hi' }, 'c1'), say('ok')], false)
  expect(look.asked).toEqual([])
  expect(look.ends[0].patch.status).toBe('success')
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
