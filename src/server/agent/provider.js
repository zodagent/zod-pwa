export const OPENROUTER_URL = 'https://openrouter.ai/api/v1'
export const DEFAULT_MODEL = 'openrouter/free'

const clean = (v) => String(v || '').trim()
const isOpenRouter = (url) => /(^|\/\/)([a-z0-9-]+\.)?openrouter\.ai(\/|$)/i.test(url)

// OpenAI's newer models refuse `max_tokens` and want `max_completion_tokens`; Gemini, Groq, Ollama and the rest only know `max_tokens`.
// OpenAI itself is known by its address; any other address that says so in a 400 is remembered and asked the other way from then on.
export const completionTokens = new Set()
export const tokensField = (baseUrl) =>
  completionTokens.has(String(baseUrl).replace(/\/+$/, '')) ||
  /(^|\/\/)([a-z0-9-]+\.)*openai\.com(\/|$)/i.test(String(baseUrl))
    ? 'max_completion_tokens'
    : 'max_tokens'
// an address the agent can call: http(s), a host, and not two addresses pasted into one
export function validAddress(u) {
  try {
    const x = new URL(u)
    return /^https?:$/.test(x.protocol) && !!x.hostname && (String(u).match(/https?:\/\//gi) || []).length === 1
  } catch {
    return false
  }
}

// settings -> what the agent will use, or why it cannot yet
export function agentConfig(settings = {}, env = process.env) {
  const baseUrl = clean(settings.llmBaseUrl).replace(/\/+$/, '') || OPENROUTER_URL
  const model = clean(settings.llmModel) || DEFAULT_MODEL
  const openrouter = isOpenRouter(baseUrl)
  const apiKey = clean(settings.llmApiKey) || (openrouter ? clean(env.OPENROUTER_API_KEY) : '')
  // OpenRouter always needs a key; a self-hosted endpoint (Ollama, LM Studio) usually does not
  const addressOk = validAddress(baseUrl)
  const ready = addressOk && (openrouter ? !!apiKey : true)
  const reason = ready
    ? ''
    : !addressOk
      ? 'the model address "' +
        baseUrl.slice(0, 80) +
        '" is not a web address (it starts with http:// or https://, like http://127.0.0.1:8787/v1): fix it in Settings > Model provider'
      : 'add an OpenRouter API key in Settings > Model provider'
  return { provider: openrouter ? 'openrouter' : 'custom', baseUrl, model, apiKey, openrouter, ready, reason }
}

// The decision model's address, from its own settings (decisionBaseUrl, decisionModel, decisionApiKey); a field left empty is the linked model's.
// null when none of the three is set: the linked model decides then.
export function decisionConfig(settings = {}, env = process.env) {
  const own = clean(settings.decisionModel) || clean(settings.decisionBaseUrl) || clean(settings.decisionApiKey)
  if (!own) return null
  return agentConfig(
    {
      ...settings,
      llmBaseUrl: clean(settings.decisionBaseUrl) || settings.llmBaseUrl,
      llmModel: clean(settings.decisionModel) || settings.llmModel,
      llmApiKey: clean(settings.decisionApiKey) || (clean(settings.decisionBaseUrl) ? '' : settings.llmApiKey),
    },
    env,
  )
}

// The agent drives the chat whenever a model is usable. There is no other way to answer: with none linked the chat says so and asks for one.
export const agentFirst = (settings = {}, env = process.env) => agentConfig(settings, env).ready
// GET {base}/models -> { ok, models: [id], hasModel?, error? }: the "Test connection" button in Settings > Model provider.
export async function testProvider(cfg, { fetchImpl = fetch, signal } = {}) {
  const headers = {
    'content-type': 'application/json',
    ...(cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {}),
  }
  const timeout = AbortSignal.timeout(15000)
  try {
    const r = await fetchImpl(`${cfg.baseUrl}/models`, {
      headers,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
    if (!r.ok)
      return {
        ok: false,
        models: [],
        error: `the provider answered ${r.status}${r.status === 401 ? ' (check the API key)' : ''}`,
      }
    const j = await r.json().catch(() => ({}))
    const models = (j.data || j.models || []).map((m) => m.id || m.name).filter(Boolean)
    return { ok: true, models, ...(cfg.model && models.length ? { hasModel: models.includes(cfg.model) } : {}) }
  } catch (e) {
    return {
      ok: false,
      models: [],
      error: `could not reach ${cfg.baseUrl} (${e.message || 'network error'})`,
    }
  }
}

// GET /api/models answered for the hub: what a provider offers, as ids. `?for=decision` asks the decision model's own address, key and
// models; without it (or with no decision settings) it is the linked provider's, exactly as before.
export async function modelsAnswer(req, settings) {
  const which = new URL(req.url).searchParams.get('for')
  // ?for=writer: the model that really writes the words (the linked one, or the free router when the linked one only answers on the Decisions API)
  if (which === 'writer') {
    const picked = new URL(req.url).searchParams.get('model') // the model picked for this chat, if it is not the saved one
    const w = await writerConfig(agentConfig(picked ? { ...settings, llmModel: picked } : settings), settings)
    return {
      ok: true,
      models: [w.model],
      writer: w.model,
      decides: (decisionConfig(settings) || agentConfig(settings)).model,
    }
  }
  // ?for=benchmark: the decision benchmark run through the saved decision model and key (the key stays on this computer): accuracy, unusable rate, latency
  if (which === 'benchmark') {
    const base = decisionConfig(settings) || agentConfig(settings)
    const picked = new URL(req.url).searchParams.get('model') // ?model= tries another model of the same address and key, nothing is saved
    const own = picked ? { ...base, model: picked } : base
    if (!own.ready) return { ok: false, error: `no decision model is ready: ${own.reason}` }
    const [{ runBench, benchTools }, { decisionsT1 }, { modelT1 }] = await Promise.all([
      import('../../engine/bench.js'),
      import('../../engine/policy/t1-decisions.js'),
      import('../../engine/policy/t1-model.js'),
    ])
    const api = await decisionApiOf(own, settings)
    const t1 = (api === 'decisions' ? decisionsT1 : modelT1)({ ...own, tools: benchTools })
    return { ok: true, model: own.model, api, ...(await runBench(t1)) }
  }
  const decision = which === 'decision'
  const own = decision ? decisionConfig(settings) : null
  const cfg = { ...(own || agentConfig(settings)), model: '' }
  // for the decision model the ones on the provider's Decisions API come first (typesafe/jev, liquid/d1, ...)
  return decision ? listDecisionModels(cfg) : testProvider(cfg)
}

// ── The model's own context window ──────────────────────────────────────────────────────────────────────────────────
// Not a fixed 128k: it is what the chosen model reports. Servers say it in the /models row (OpenRouter `context_length`, vLLM
// `max_model_len`, LM Studio `max_context_length`, Gemini `inputTokenLimit`, others `context_window`); Ollama says it on /api/show;
// for the rest the model's name is matched against the families whose windows are public. Nothing found: null (the caller keeps
// the number the person typed in Settings, else 128000).
const WINDOW_FIELDS = [
  'context_length',
  'context_window',
  'max_model_len',
  'max_context_length',
  'max_context_window',
  'inputTokenLimit',
  'input_token_limit',
  'n_ctx',
  'context_size',
]
const KNOWN_WINDOWS = [
  [/gemini-(1\.5-pro|2\.|3|[4-9])/i, 1048576],
  [/gemini-1\.5-flash/i, 1048576],
  [/gemini/i, 1048576],
  [/claude.*(opus|sonnet)[-.]?(4|5)|claude-(fable|opus|sonnet|haiku)-5|fable/i, 200000],
  [/claude/i, 200000],
  [/gpt-4\.1|gpt-5|o[134](-|$)/i, 400000],
  [/gpt-4o|gpt-4-turbo/i, 128000],
  [/gpt-3\.5/i, 16385],
  [/gpt-4/i, 8192],
  [/llama-?3\.[123]|llama-?4/i, 131072],
  [/qwen-?(2\.5|3)|qwq/i, 131072],
  [/deepseek/i, 131072],
  [/mistral|mixtral|codestral/i, 131072],
  [/kimi|moonshot/i, 262144],
  [/grok/i, 256000],
  [/glm-?4/i, 131072],
  [/gemma-?3/i, 131072],
]
const windows = new Map() // base|model -> { window, source }
const wkey = (cfg) => `${String(cfg.baseUrl || '').replace(/\/+$/, '')}|${String(cfg.model || '')}`
const asWindow = (v) => {
  const n = Number(v)
  return Number.isFinite(n) && n >= 2048 ? Math.round(n) : 0
}
export const cachedWindow = (cfg) => windows.get(wkey(cfg))?.window || 0

export const __resetWindows = () => windows.clear()

export async function resolveContextWindow(cfg, { fetchImpl = fetch, signal } = {}) {
  const key = wkey(cfg),
    hit = windows.get(key)
  if (hit) return hit
  const headers = { ...(cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {}) }
  const bare = String(cfg.model || '').replace(/^models\//, '')
  const timed = (ms) => {
    const timeout = AbortSignal.timeout(ms)
    return signal ? AbortSignal.any([signal, timeout]) : timeout
  }
  let found = null
  try {
    // 1. the provider's own model list
    const r = await fetchImpl(`${cfg.baseUrl}/models`, { headers, signal: timed(8000) })
    if (r.ok) {
      const j = await r.json().catch(() => ({}))
      const row = (j.data || j.models || []).find((m) =>
        [m.id, m.name, m.model].some((x) => String(x || '').replace(/^models\//, '') === bare),
      )
      if (row) {
        for (const f of WINDOW_FIELDS) {
          const w = asWindow(row[f] ?? row.top_provider?.[f] ?? row.meta?.[f])
          if (w) {
            found = { window: w, source: 'provider' }
            break
          }
        }
      }
    }
  } catch {
    /* the list is optional */
  }
  if (!found && !isOpenRouter(cfg.baseUrl)) {
    // 2. Ollama: /api/show carries "<arch>.context_length"
    try {
      const root = String(cfg.baseUrl).replace(/\/v1$/, '')
      const r = await fetchImpl(`${root}/api/show`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ model: cfg.model, name: cfg.model }),
        signal: timed(5000),
      })
      if (r.ok) {
        const j = await r.json().catch(() => ({}))
        const k = Object.keys(j.model_info || {}).find((x) => /\.context_length$/.test(x))
        const w = k && asWindow(j.model_info[k])
        if (w) found = { window: w, source: 'provider' }
      }
    } catch {
      /* not Ollama */
    }
  }
  if (!found) {
    const row = KNOWN_WINDOWS.find(([re]) => re.test(bare))
    if (row) found = { window: row[1], source: 'model name' }
  }
  if (found) windows.set(key, found)
  return found
}

// ── Decision models: the models a provider serves on its Decisions API ───────────────────────────────────────────────────
// OpenRouter lists them with GET {address}/models?output_modalities=decisions (typesafe/jev-1.16, liquid/d1.3, perplexity/pplx-decider...) and
// serves them at POST {address}/decisions. They answer typed questions, they do not chat, so the engine drives them differently
// (engine/policy/t1-decisions.js). Asked once in a while per address; an address that does not know the filter lists nothing.
const decisionLists = new Map() // address -> { at, ids }
const DECISIONS_TTL = 10 * 60000

export async function decisionModelIds(cfg, { fetchImpl = fetch, signal, now = Date.now() } = {}) {
  const key = cfg.baseUrl
  const hit = decisionLists.get(key)
  if (hit && now - hit.at < (hit.ids.size ? DECISIONS_TTL : 30000)) return hit.ids // a failed ask is tried again soon, not remembered for ten minutes
  let ids = []
  try {
    const res = await fetchImpl(`${cfg.baseUrl}/models?output_modalities=decisions`, {
      // the list is public: no key is sent for it
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000),
    })
    if (res.ok) {
      const body = await res.json()
      // an address that ignores the filter returns every model: only those that say they answer with decisions count
      ids = (body?.data || [])
        .filter(
          (m) =>
            (m?.architecture?.output_modalities || []).includes('decisions') ||
            (m?.endpoints || []).includes('/api/v1/decisions'),
        )
        .map((m) => String(m.id))
    }
  } catch {
    /* unreachable or not listed: no decision models are known here */
  }
  const set = new Set(ids)
  decisionLists.set(key, { at: now, ids: set })
  return set
}

/** How to talk to this decision model: 'decisions' (typed questions) or 'chat' (tool calling). settings.decisionApi overrides the address's own list. */
export async function decisionApiOf(cfg, settings = {}, opts = {}) {
  const forced = clean(settings.decisionApi)
  if (forced === 'chat' || forced === 'decisions') return forced
  return (await decisionModelIds(cfg, opts)).has(cfg.model) ? 'decisions' : 'chat'
}

/** The models to choose from for the decision model: the ones on the Decisions API first, then the provider's others. One request: the rows say what each answers with. */
export async function listDecisionModels(cfg, { fetchImpl = fetch, signal } = {}) {
  try {
    const res = await fetchImpl(`${cfg.baseUrl}/models`, {
      headers: cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {},
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000),
    })
    if (!res.ok) return testProvider({ ...cfg, model: '' }, { fetchImpl, signal })
    const rows = (await res.json())?.data || []
    const isDecisions = (m) =>
      (m?.architecture?.output_modalities || []).includes('decisions') ||
      (m?.endpoints || []).includes('/api/v1/decisions')
    let own = rows.filter(isDecisions).map((m) => String(m.id))
    const rest = rows.filter((m) => !isDecisions(m)).map((m) => String(m.id))
    // OpenRouter keeps decisions models out of its plain list: they come with the output_modalities filter (a second ask, there only)
    if (!own.length && /(^|\/\/)([a-z0-9-]+\.)*openrouter\.ai(\/|$)/i.test(cfg.baseUrl))
      own = [...(await decisionModelIds(cfg, { fetchImpl, signal }))].filter((id) => !rest.includes(id))
    if (own.length) decisionLists.set(cfg.baseUrl, { at: Date.now(), ids: new Set(own) })
    return { ok: true, models: [...own, ...rest], decisions: own.length }
  } catch (e) {
    return { ok: false, error: String(e?.message || e).slice(0, 200) }
  }
}

export const __resetDecisionLists = () => decisionLists.clear()

/**
 * The model that writes words and programs. Normally the linked model; but a linked model that answers only on the Decisions API (typesafe/jev...)
 * cannot write them, so on an address that has a free router the writer is that router (settings.decisionWriter names another).
 */
export async function writerConfig(cfg, settings = {}, opts = {}) {
  if (!cfg.ready) return cfg
  const named = clean(settings.decisionWriter)
  if (named) return { ...cfg, model: named }
  if ((await decisionModelIds(cfg, opts)).has(cfg.model) && cfg.openrouter) return { ...cfg, model: DEFAULT_MODEL }
  return cfg
}

// the colours a phrase evokes, from the decision model (src/server/agent/colors.js), answered by the hub at /api/colors
export { colorsAnswer } from './colors.js'
export { i18nAnswer } from './i18n.js' // the window's labels in another language (GET/POST /api/i18n)
export { makeAnswer } from './make-answer.js'
