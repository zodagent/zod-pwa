import { afterAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// When the linked model fails, the chat says why in a sentence, once - and does not also claim that no model is linked.
const dir = mkdtempSync(join(tmpdir(), 'zod-model-failure-'))
const was = { ZOD_AGENT_DB: process.env.ZOD_AGENT_DB, ZOD_DATA_DIR: process.env.ZOD_DATA_DIR }
process.env.ZOD_AGENT_DB = join(dir, 'agent')
process.env.ZOD_DATA_DIR = join(dir, 'data')
const H = await (await import('../../helpers/agent-under-test.js')).loadAgent()
const { createRunAuthority } = await import('../../../src/server/agent/run-authority.js')
const { runChat } = await import('../../../src/server/runs/run-engine.js')
H.__useProvider()
afterAll(async () => {
  await H.closeAgent()
  rmSync(dir, { recursive: true, force: true })
})

const failing = (status, body) => Bun.serve({ port: 0, fetch: () => new Response(body, { status }) })
const texts = (events) =>
  events
    .filter((e) => e.kind === 'token')
    .map((e) => e.text)
    .join('')
async function runWith(status, body, extra = {}) {
  const server = failing(status, body),
    events = []
  try {
    await runChat(
      {
        runId: `fail-${status}`,
        prompt: 'hello there',
        settings: { llmBaseUrl: `http://127.0.0.1:${server.port}/v1`, llmModel: 'm1', llmApiKey: 'k', ...extra },
        authority: createRunAuthority({ source: 'ui', attended: true }),
      },
      (e) => events.push(e),
      {},
    )
  } finally {
    server.stop(true)
  }
  return events
}

test('a provider that is overloaded: one plain sentence, no raw JSON, no "no model is linked"', async () => {
  const t = texts(await runWith(503, JSON.stringify({ error: { message: 'upstream overloaded' } })))
  expect(t).toContain('The model did not answer: the provider is overloaded right now')
  expect(t).not.toContain('{"')
  expect(t).not.toContain('No model is linked')
}, 30000)

test('a refused key says so and points at the setting', async () => {
  const t = texts(await runWith(401, JSON.stringify({ error: { message: 'Incorrect API key provided' } })))
  expect(t).toContain('refused the API key')
  expect(t).toContain('Settings > Model provider')
  expect(t).not.toContain('No model is linked')
}, 30000)

test('no key at all is still the "link a model" message', async () => {
  const events = []
  await runChat(
    {
      runId: 'nokey',
      prompt: 'hi',
      settings: { llmBaseUrl: 'https://openrouter.ai/api/v1', llmModel: 'm', llmApiKey: '' },
      authority: createRunAuthority({ source: 'ui', attended: true }),
    },
    (e) => events.push(e),
    {},
  )
  expect(texts(events)).toContain('No model is linked')
})

test('a retry note before any message exists does not make an empty bubble: it rides on the first message that does', async () => {
  const { createPainter } = await import('../../../src/server/agent/paint.js')
  const ev = [],
    p = createPainter({ runId: 'r', emit: (e) => ev.push(e), model: 'm' })
  p.think('The model did not answer: the provider is overloaded. Trying again…')
  expect(ev).toEqual([]) // nothing opened
  p.token('Answer')
  p.close()
  expect(ev.map((e) => e.kind)).toEqual(['msg_start', 'thinking', 'token', 'msg_end'])
  const q = createPainter({ runId: 'r2', emit: (e) => ev.push(e), model: 'm' })
  ev.length = 0
  q.think('only a note')
  q.close()
  expect(ev).toEqual([]) // a run that never says anything leaves no bubble
})

afterAll(() => {
  for (const [k, v] of [
    ['ZOD_AGENT_DB', was.ZOD_AGENT_DB],
    ['ZOD_DATA_DIR', was.ZOD_DATA_DIR],
  ]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
