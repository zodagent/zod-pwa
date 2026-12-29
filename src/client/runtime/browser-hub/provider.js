// The model the person linked in Settings: an OpenAI-compatible address, a model name and a key (kept in this browser, never in the settings file).
const OPENROUTER = 'https://openrouter.ai/api/v1'
const DEFAULT_MODEL = 'openrouter/free' // what Settings shows, and what OpenRouter's free router is called
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|192\.168\.|10\.)/

export function providerOf(settings, key) {
  const base = String(settings.llmBaseUrl || OPENROUTER).replace(/\/+$/, '')
  const model = settings.llmModel || (base === OPENROUTER ? DEFAULT_MODEL : '') // Settings shows it as the default, so it counts as chosen
  const local = LOCAL.test(base)
  const ready = !!model && (!!key || local)
  const reason = !model ? 'no model is chosen' : 'there is no key for it'
  return { base, model, key: key || '', local, ready, reason: ready ? '' : reason }
}

const clean = (v) => String(v || '').trim()

const DEFAULT_DECIDER = 'typesafe/jev-1.16'
/** With nothing set, and the linked model on OpenRouter with a key, the decision model is Jev there, with the same key (a decision costs a fraction of a cent). Turned off with settings.decisionOff. */
function defaultDecider(settings, getKey) {
  if (settings.decisionOff) return null
  const p = providerOf(settings, getKey('llmApiKey'))
  return p.ready && p.base === OPENROUTER ? { ...p, model: DEFAULT_DECIDER, isDefault: true } : null
}

/**
 * The decision model: its own address, model and key when Settings > Decision model sets any of them, else null (the linked model decides).
 * The key of the linked model is used for it only when no separate address is given.
 */
export function decisionOf(settings, getKey) {
  const own = clean(settings.decisionModel) || clean(settings.decisionBaseUrl) || clean(getKey('decisionApiKey'))
  if (!own) return defaultDecider(settings, getKey)
  const baseOwn = clean(settings.decisionBaseUrl)
  return providerOf(
    {
      ...settings,
      llmBaseUrl: baseOwn || settings.llmBaseUrl,
      llmModel: clean(settings.decisionModel) || settings.llmModel,
    },
    clean(getKey('decisionApiKey')) || (baseOwn ? '' : getKey('llmApiKey')),
  )
}

/** One answer from the linked model, as text (for places that only need words back, such as translating labels). */
export function createCompleter({ fetchImpl, getSettings, getKey }) {
  return async function complete(prompt, { system = '', timeoutMs = 90000 } = {}) {
    const p = providerOf(getSettings(), getKey('llmApiKey'))
    if (!p.ready) throw new Error(`no model is linked: ${p.reason}`)
    const res = await fetchImpl(`${p.base}/chat/completions`, {
      method: 'POST',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'content-type': 'application/json', ...(p.key ? { authorization: `Bearer ${p.key}` } : {}) },
      body: JSON.stringify({
        model: p.model,
        stream: false,
        messages: [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content: String(prompt) }],
      }),
    })
    if (!res.ok) throw new Error(`the model answered ${res.status}`)
    const j = await res.json()
    return String(j.choices?.[0]?.message?.content || '')
  }
}

/** The models the linked provider offers (its own /models list): { ok, models } or { ok: false, error }. */
export function createModelLister({ fetchImpl, getSettings, getKey }) {
  return async () => {
    const cfg = providerOf(getSettings(), getKey('llmApiKey'))
    try {
      const r = await fetchImpl(`${cfg.base}/models`, {
        headers: cfg.key ? { authorization: `Bearer ${cfg.key}` } : {},
      })
      if (!r.ok) return { ok: false, error: `the provider answered ${r.status}` }
      const j = await r.json()
      return {
        ok: true,
        models: (j.data || j.models || []).map((m) => (typeof m === 'string' ? m : m.id || m.name)).filter(Boolean),
      }
    } catch {
      return { ok: false, error: 'the provider could not be reached from this browser' }
    }
  }
}

/** The models behind one tool call: with a decision model, it chose the step and the chat model wrote the call; with none, the chat model did both (`wrote` only). */
export const stepBy = (models, provider) =>
  models?.decision ? { chose: models.decision, wrote: models.chat } : { wrote: String(provider?.model || '') }
