import { beforeEach, describe, expect, test } from 'bun:test'
import { approvalFor } from '../../../src/server/agent/core-tools.js'
import {
  __resetWindows,
  agentConfig,
  agentFirst,
  cachedWindow,
  DEFAULT_MODEL,
  decisionConfig,
  OPENROUTER_URL,
  resolveContextWindow,
  testProvider,
} from '../../../src/server/agent/provider.js'

test('OpenRouter and openrouter/free are the defaults; the key comes from settings or the environment, never from code', () => {
  const c = agentConfig({}, {})
  expect(c).toMatchObject({
    provider: 'openrouter',
    baseUrl: OPENROUTER_URL,
    model: DEFAULT_MODEL,
    openrouter: true,
    ready: false,
  })
  expect(DEFAULT_MODEL).toBe('openrouter/free')
  expect(c.reason).toMatch(/OpenRouter API key/)
  expect(agentConfig({}, { OPENROUTER_API_KEY: ' k1 ' })).toMatchObject({ apiKey: 'k1', ready: true })
  expect(agentConfig({ llmApiKey: 'mine' }, { OPENROUTER_API_KEY: 'env' }).apiKey).toBe('mine')
})

test('any OpenAI-compatible address works; a self-hosted one needs no key', () => {
  const c = agentConfig({ llmBaseUrl: 'http://localhost:11434/v1/', llmModel: 'llama3.1' }, {})
  expect(c).toMatchObject({ provider: 'custom', baseUrl: 'http://localhost:11434/v1', model: 'llama3.1', ready: true })
  expect(agentConfig({ llmBaseUrl: 'https://eu.openrouter.ai/api/v1' }, {}).openrouter).toBe(true)
  expect(agentConfig({ llmBaseUrl: 'https://not-openrouter.example.com/v1' }, {}).openrouter).toBe(false)
})

test('the agent drives the chat only when a model is usable and the person has not chosen the router', () => {
  expect(agentFirst({}, {})).toBe(false)
  expect(agentFirst({ llmApiKey: 'k' }, {})).toBe(true)
  expect(agentFirst({ llmApiKey: 'k', agentMode: 'router' }, {})).toBe(true) // there is no router mode any more: a usable model always answers
  expect(agentFirst({ llmBaseUrl: 'http://localhost:1234/v1' }, {})).toBe(true)
})

test('the decision model has its own address, key and model; a field left empty is the linked model’s', () => {
  const linked = { llmBaseUrl: 'https://openrouter.ai/api/v1', llmModel: 'big', llmApiKey: 'k' }
  expect(decisionConfig({})).toBe(null) // nothing set: the linked model decides
  expect(decisionConfig(linked)).toBe(null)
  // a local address with its own model: the linked model is not asked to decide
  expect(
    decisionConfig({
      ...linked,
      decisionBaseUrl: 'http://127.0.0.1:11434/v1',
      decisionModel: 'qwen2.5:1.5b',
    }),
  ).toMatchObject({
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5:1.5b',
    apiKey: '',
    provider: 'custom',
    ready: true,
  })
  // a model name alone decides at the linked address, with the linked key
  expect(decisionConfig({ ...linked, decisionModel: 'small' })).toMatchObject({
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'small',
    apiKey: 'k',
    ready: true,
  })
  // its own key at the linked address
  expect(decisionConfig({ ...linked, decisionApiKey: 'other' }).apiKey).toBe('other')
  // an address that is not a web address says so here, not as a connection error later, and the linked model still decides
  const bad = decisionConfig({ ...linked, decisionBaseUrl: 'localhost:11434' })
  expect(bad.ready).toBe(false)
  expect(bad.reason).toContain('not a web address')
  expect(agentFirst({ ...linked, decisionBaseUrl: 'localhost:11434' }, {})).toBe(true)
})

test("what needs a person's approval: a file written, nothing for a read", () => {
  expect(approvalFor('files_write', { path: 'workspace/memory/m1.md' })).toBe('Write the file workspace/memory/m1.md')
  expect(approvalFor('files_read', { path: 'workspace/memory/m1.md' })).toBe('')
})

test('testProvider lists models and flags a missing one', async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ data: [{ id: 'a' }, { id: 'b' }] }) })
  const r = await testProvider({ baseUrl: 'http://x/v1', model: 'zzz' }, { fetchImpl })
  expect(r.ok).toBe(true)
  expect(r.models).toEqual(['a', 'b'])
  expect(r.hasModel).toBe(false)
  const bad = await testProvider({ baseUrl: 'http://x/v1' }, { fetchImpl: async () => ({ ok: false, status: 401 }) })
  expect(bad.ok).toBe(false)
  expect(bad.error).toContain('API key')
})

import { agentConfig as cfgOf, validAddress } from '../../../src/server/agent/provider.js'

test('an address that is not a web address (or two pasted into one) is refused with a plain reason, instead of a connection error', () => {
  expect(validAddress('http://127.0.0.1:8787/v1')).toBe(true)
  expect(validAddress('https://openrouter.ai/api/v1')).toBe(true)
  expect(validAddress('https://ophttp://127.0.0.1:8787/v1enrouter.ai/api/v1')).toBe(false)
  expect(validAddress('127.0.0.1:8787')).toBe(false)
  expect(validAddress('localhost')).toBe(false)
  const c = cfgOf({ llmBaseUrl: 'https://ophttp://127.0.0.1:8787/v1enrouter.ai/api/v1', llmModel: 'm' })
  expect(c.ready).toBe(false)
  expect(c.reason).toContain('not a web address')
  expect(cfgOf({ llmBaseUrl: 'http://127.0.0.1:8787/v1', llmModel: 'm' })).toMatchObject({
    ready: true,
    provider: 'custom',
    apiKey: '',
  }) // a local model needs no key
  expect(cfgOf({}).ready).toBe(false) // OpenRouter by default needs its key
})

describe("the model's own context window", () => {
  const reply =
    (body, ok = true) =>
    async () => ({ ok, json: async () => body })
  beforeEach(() => __resetWindows())
  test("reads it from the provider's model list", async () => {
    const cfg = { baseUrl: 'http://x/v1', model: 'm1' }
    const w = await resolveContextWindow(cfg, { fetchImpl: reply({ data: [{ id: 'm1', context_length: 40960 }] }) })
    expect(w).toEqual({ window: 40960, source: 'provider' })
    expect(cachedWindow(cfg)).toBe(40960)
  })
  test('falls back to the model family when the list says nothing', async () => {
    const w = await resolveContextWindow(
      { baseUrl: 'http://y/v1', model: 'gemini-2.5-flash' },
      { fetchImpl: reply({ data: [{ id: 'gemini-2.5-flash' }] }) },
    )
    expect(w).toEqual({ window: 1048576, source: 'model name' })
  })
  test('null for a model nobody knows', async () => {
    expect(
      await resolveContextWindow(
        { baseUrl: 'http://z/v1', model: 'my-private-model' },
        { fetchImpl: reply({}, false) },
      ),
    ).toBe(null)
  })
})
