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

/**
 * The decision model: its own address, model and key when Settings > Decision model sets any of them, else null (the linked model decides).
 * The key of the linked model is used for it only when no separate address is given.
 */
export function decisionOf(settings, getKey) {
  const own = clean(settings.decisionModel) || clean(settings.decisionBaseUrl) || clean(getKey('decisionApiKey'))
  if (!own) return null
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
