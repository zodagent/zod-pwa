// The model the person linked in Settings: an OpenAI-compatible address, a model name and a key (kept in this browser, never in the settings file).
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|192\.168\.|10\.)/

export function providerOf(settings, key) {
  const base = String(settings.llmBaseUrl || 'https://openrouter.ai/api/v1').replace(/\/+$/, '')
  const model = settings.llmModel || ''
  const local = LOCAL.test(base)
  const ready = !!model && (!!key || local)
  const reason = !model ? 'no model is chosen' : 'there is no key for it'
  return { base, model, key: key || '', local, ready, reason: ready ? '' : reason }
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
