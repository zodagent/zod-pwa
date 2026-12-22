import { randomUUID } from 'node:crypto'
import { BACKGROUND_CONTEXT } from '../../engine/context.js'
import { defineTask } from '../../engine/define.js'
import { admitNormalOperation, assertNormalOperation } from '../core/maintenance.js'
import { once } from '../core/once.js'
import { homeConversation, saveHomeConversation } from './conversation-map.js'
import { saveFile } from './files.js'
import { agentConfig, completionTokens, resolveContextWindow, testProvider, tokensField } from './provider.js'
import { createRunAuthority, runAuthorityFor, trustedRunAuthority } from './run-authority.js'

const ctx = BACKGROUND_CONTEXT
export const PROVIDER_KIND = 'zod.provider'
const HOME = 'provider'
const MAX_MEDIA_BYTES = 50 * 1024 * 1024
const payloads = new Map()
const homes = once(() => ({ home: null, homeHarness: null })) // the agent's home conversation

const settingsSnapshot = (settings = {}) =>
  Object.fromEntries(
    ['llmBaseUrl', 'llmModel', 'imageModel', 'ttsModel', 'ttsVoice']
      .filter((key) => settings[key] !== undefined)
      .map((key) => [key, settings[key]]),
  )

const authoritySnapshot = (authority) => ({
  source: authority.source,
  attended: authority.attended,
  readOnly: authority.readOnly,
  instructions: authority.instructions,
  tools: authority.tools ? [...authority.tools] : null,
  program: authority.program ? { ...authority.program } : null,
})

const failed = (message) => ({ status: 'terminal', outcome: { status: 'failed', error: { message } } })
const timed = (ms, signal) => AbortSignal.any([signal, AbortSignal.timeout(ms)])

async function textOperation(input, payload, signal) {
  const cfg = agentConfig({ ...input.settings, ...(payload.apiKey ? { llmApiKey: payload.apiKey } : {}) })
  if (!cfg.ready) throw new Error(`no model is linked: ${cfg.reason}`)
  const messages = [
    ...(input.system ? [{ role: 'system', content: input.system }] : []),
    { role: 'user', content: String(input.prompt || '') },
  ]
  const fetchImpl = payload.fetchImpl || globalThis.fetch
  const ask = (base) =>
    fetchImpl(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {}),
        'x-title': 'Zod',
      },
      body: JSON.stringify({ model: cfg.model, messages, [tokensField(base)]: 1200 }),
      signal: timed(input.timeoutMs || 90000, signal),
    })
  let response = await ask(cfg.baseUrl)
  if (response.status === 400) {
    const said = await response
      .clone()
      .text()
      .catch(() => '')
    if (/max_completion_tokens/.test(said) && /max_tokens/.test(said)) {
      completionTokens.add(cfg.baseUrl)
      response = await ask(cfg.baseUrl)
    }
  }
  if (!response.ok)
    throw new Error(
      `the model provider answered ${response.status}: ${String(await response.text().catch(() => '')).slice(0, 200)}`,
    )
  const body = await response.json()
  const text = body?.choices?.[0]?.message?.content
  if (typeof text !== 'string' || !text.trim()) throw new Error('the model returned no text')
  return text.trim()
}

async function mediaOperation(input, payload, signal) {
  const cfg = agentConfig({ ...input.settings, ...(payload.apiKey ? { llmApiKey: payload.apiKey } : {}) })
  if (!cfg.ready) throw new Error(`no model provider is linked: ${cfg.reason}`)
  const fetchImpl = payload.fetchImpl || globalThis.fetch
  const image = input.operation === 'image'
  const path = image ? '/images/generations' : '/audio/speech'
  const body = image
    ? { model: input.model, prompt: String(input.prompt || '').slice(0, 4000), n: 1, size: input.size }
    : {
        model: input.model,
        input: String(input.prompt || '').slice(0, 4000),
        voice: input.voice,
        response_format: 'mp3',
      }
  const response = await fetchImpl(cfg.baseUrl + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {}) },
    body: JSON.stringify(body),
    signal: timed(input.timeoutMs || 120000, signal),
  })
  if (!response.ok)
    throw new Error(
      `the provider answered ${response.status}: ${String(await response.text().catch(() => '')).slice(0, 200)}`,
    )
  if (!image)
    return saveFile(`speech-${Date.now().toString(36)}.mp3`, Buffer.from(await response.arrayBuffer()), {
      type: 'audio/mpeg',
      by: 'agent',
    })
  const json = await response.json()
  const data = json?.data?.[0]
  if (!data) throw new Error('the provider returned no image')
  let bytes
  if (data.b64_json) bytes = Buffer.from(data.b64_json, 'base64')
  else if (data.url) {
    const imageResponse = await fetchImpl(data.url, { signal: timed(input.timeoutMs || 120000, signal) })
    if (!imageResponse.ok) throw new Error(`the image address answered ${imageResponse.status}`)
    bytes = Buffer.from(await imageResponse.arrayBuffer())
  } else throw new Error('the provider returned neither image data nor an address')
  if (bytes.length > MAX_MEDIA_BYTES) throw new Error('the generated image is larger than 50 MB')
  return saveFile(`image-${Date.now().toString(36)}.png`, bytes, { type: 'image/png', by: 'agent' })
}

async function execute(input, payload, signal) {
  assertNormalOperation()
  if (input.operation === 'text') return textOperation(input, payload, signal)
  if (input.operation === 'image' || input.operation === 'speech') return mediaOperation(input, payload, signal)
  const cfg = agentConfig({ ...input.settings, ...(payload.apiKey ? { llmApiKey: payload.apiKey } : {}) })
  const fetchImpl = payload.fetchImpl || globalThis.fetch
  if (input.operation === 'models') return testProvider(cfg, { fetchImpl, signal })
  if (input.operation === 'window') return resolveContextWindow(cfg, { fetchImpl, signal })
  throw new Error(`unknown provider operation "${input.operation}"`)
}

export const ProviderTask = defineTask({
  name: PROVIDER_KIND,
  version: 1,
  initial: () => ({ phase: 'run' }),
  phases: {
    run: async (task, runtime, context) => {
      const started = await runtime.memo('started', context)
      if (started) throw new Error('the provider call was interrupted and will not be repeated; ask again to retry')
      const payload = payloads.get(task.input.payload)
      if (!payload) throw new Error('the provider call lost its private payload; ask again to retry')
      payloads.delete(task.input.payload)
      await runtime.memo('started', true, context)
      try {
        const result = await execute(task.input, payload, runtime.signal)
        await runtime.commit(() => ({ status: 'terminal', outcome: { status: 'completed', result } }), context)
      } catch (error) {
        if (runtime.signal.aborted) throw error
        await runtime.commit(() => failed(String(error?.message || error)), context)
      }
    },
  },
  abort: async (task, runtime, context) => {
    const reason = task.abortReason === 'restart' ? 'restart' : 'cancelled'
    await runtime.commit(() => ({ status: 'terminal', outcome: { status: 'aborted', reason } }), context)
  },
})

async function providerHome(harness) {
  const h = homes()
  if (h.home && h.homeHarness === harness) return h.home
  h.homeHarness = harness
  h.home = (async () => {
    const id = homeConversation(HOME)
    if (id > 0) {
      const existing = await harness.conversation(id, ctx).catch(() => null)
      if (existing) return existing
    }
    const conversation = await harness.createConversation({ ownership: { kind: 'ownerless' } }, ctx)
    saveHomeConversation(HOME, conversation.id)
    return conversation
  })()
  try {
    return await h.home
  } catch (error) {
    h.home = null
    throw error
  }
}

const outcomeOf = (settled) => {
  const outcome = settled?.state?.outcome
  if (outcome?.status === 'completed') return outcome.result
  if (outcome?.status === 'aborted') throw new Error('the provider call was cancelled')
  throw new Error(outcome?.error?.message || 'the provider call did not finish')
}

export async function runProviderOperation(operation, fields = {}, options = {}) {
  const parent = options.api?.conversationId ? runAuthorityFor(options.api.conversationId) : null
  const authority =
    options.authority ||
    parent ||
    createRunAuthority({
      source: options.source || 'self',
      attended: options.attended === true,
      readOnly: options.readOnly === true,
      program: options.program || null,
    })
  if (!trustedRunAuthority(authority)) throw new Error('a provider call needs a server-issued authority')
  const token = randomUUID()
  const timer = setTimeout(() => payloads.delete(token), 10 * 60 * 1000)
  timer.unref?.()
  payloads.set(token, {
    apiKey: options.settings?.llmApiKey || '',
    fetchImpl: options.fetchImpl,
    bytes: options.bytes,
  })
  const input = {
    operation,
    ...fields,
    settings: settingsSnapshot(options.settings),
    authority: authoritySnapshot(authority),
    payload: token,
  }
  const context = options.context || ctx
  const signal = options.signal || context?.abortSignal
  let stop
  let taskId
  try {
    const release = admitNormalOperation()
    try {
      if (options.api) {
        taskId = await options.api.createTask(
          ProviderTask,
          input,
          { ownership: { kind: 'task', taskId: options.api.taskId }, abandonOnRestart: true },
          context,
        )
      } else {
        const { getAgent } = await import('./engine-host.js')
        const { harness } = await getAgent()
        const conversation = await providerHome(harness)
        taskId = await conversation.commit(
          (tx) => tx.createTask(ProviderTask, input, { ownership: { kind: 'conversation' }, abandonOnRestart: true }),
          context,
        )
        harness.resume()
      }
    } finally {
      release()
    }
    if (signal) {
      // a stop of the run stops the request: through the caller's own task api, else through the engine's
      stop = () => {
        if (options.api?.abortTask) return void options.api.abortTask(taskId, ctx).catch(() => {})
        import('./engine-host.js')
          .then(({ getAgent }) => getAgent())
          .then(({ harness }) => harness.abortTask(taskId, ctx))
          .catch(() => {})
      }
      if (signal.aborted) stop()
      else signal.addEventListener('abort', stop, { once: true })
    }
    const settled = options.api
      ? await options.api.waitForTask(taskId, context)
      : await (await import('./engine-host.js')).getAgent().then(({ harness }) => harness.waitForTask(taskId, ctx))
    return outcomeOf(settled)
  } finally {
    if (stop && signal) signal.removeEventListener('abort', stop)
    payloads.delete(token)
    clearTimeout(timer)
  }
}

export function probeProvider(cfg, options = {}) {
  return runProviderOperation(
    'models',
    {},
    {
      ...options,
      settings: { llmBaseUrl: cfg.baseUrl, llmModel: cfg.model || '', llmApiKey: cfg.apiKey || '' },
    },
  )
}

export function providerWindow(cfg, options = {}) {
  return runProviderOperation(
    'window',
    {},
    {
      ...options,
      settings: { llmBaseUrl: cfg.baseUrl, llmModel: cfg.model || '', llmApiKey: cfg.apiKey || '' },
    },
  )
}
