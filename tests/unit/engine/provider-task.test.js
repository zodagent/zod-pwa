import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTasks } from '../../../src/engine/tasks.js'

// provider calls as native tasks
const dir = mkdtempSync(join(tmpdir(), 'zod-provider-'))
const was = {
  ZOD_DATA_DIR: process.env.ZOD_DATA_DIR,
  ZOD_AGENT_DB: process.env.ZOD_AGENT_DB,
  ZOD_CONFIG_DIR: process.env.ZOD_CONFIG_DIR,
}
process.env.ZOD_DATA_DIR = join(dir, 'data')
process.env.ZOD_AGENT_DB = join(dir, 'agent')
process.env.ZOD_CONFIG_DIR = join(dir, 'config')

let P, policy, effects, harness, api
const settings = { llmBaseUrl: 'http://offline.test/v1', llmModel: 'offline', llmApiKey: 'never-persist-this' }

beforeAll(async () => {
  P = await import('../../../src/server/agent/provider-task.js')
  policy = await import('../../../src/server/agent/tool-policy.js')
  ;({ readEffects: effects } = await import('../../../src/server/capability/effects.js'))
  harness = createTasks({ dir: join(dir, 'tasks'), definitions: [P.ProviderTask] })
  api = {
    conversationId: 1,
    commit: harness.commit,
    getTask: harness.getTask,
    waitForTask: harness.waitForTask,
    abortTask: harness.abortTask,
    createTask: (def, input, options) => harness.commit((tx) => tx.createTask(def, input, options)),
  }
})
afterAll(() => {
  policy.setPolicy({ model_window: '' })
  rmSync(dir, { recursive: true, force: true })
})

const providerTasks = async () =>
  (await harness.commit((tx) => tx.scanTasks({ kind: P.PROVIDER_KIND, order: 'descending' }, 20))).items

test('provider work is a task and its persisted input contains no key or function', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ choices: [{ message: { content: 'offline answer' } }] }))
  const value = await P.runProviderOperation('text', { prompt: 'offline prompt' }, { settings, fetchImpl, api })
  expect(value).toBe('offline answer')
  const task = (await providerTasks())[0]
  expect(JSON.stringify(task.input)).not.toContain('never-persist-this')
  expect(JSON.stringify(task.input)).not.toContain('llmApiKey')
  expect(task.input).toMatchObject({ operation: 'text', prompt: 'offline prompt', settings: { llmModel: 'offline' } })
  expect(task.options.abandonOnRestart).toBe(true)
  expect(task.input.payload).toMatch(/^[a-f0-9-]{36}$/)
})

test('stopping the run cancels the provider request and records an aborted outcome', async () => {
  let signal
  const fetchImpl = async (_url, options) => {
    signal = options.signal
    return await new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
    })
  }
  const ac = new AbortController()
  const pending = P.runProviderOperation(
    'text',
    { prompt: 'x' },
    { settings, fetchImpl, api, signal: ac.signal },
  ).catch((e) => e)
  let provider
  for (let i = 0; i < 100; i++) {
    provider = (await providerTasks())[0]
    if (provider?.state.checkpoint?.phase === 'run' && signal) break
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  expect(signal?.aborted).toBe(false)
  ac.abort()
  await pending
  const settled = await harness.waitForTask(provider.id)
  expect(settled.state.outcome.status).toBe('aborted')
  expect(signal.aborted).toBe(true)
})

test('model HTTP capabilities obey policy even for attended owner calls and record effects', async () => {
  await import('../../../src/server/agent/model-capabilities.js')
  policy.setPolicy({ model_window: 'off' })
  const { registry: governed } = await import('../../../src/server/capability/bridge.js')
  const denied = await governed.call('model.window', {}, { source: 'person', override: 'allow', reason: 'window' })
  expect(denied).toMatchObject({ ok: false, refused: true })
  expect(effects(1)[0]).toMatchObject({ capability: 'model.window', source: 'person', status: 'refused' })
})

afterAll(() => {
  for (const [k, v] of [
    ['ZOD_DATA_DIR', was.ZOD_DATA_DIR],
    ['ZOD_AGENT_DB', was.ZOD_AGENT_DB],
    ['ZOD_CONFIG_DIR', was.ZOD_CONFIG_DIR],
  ]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
