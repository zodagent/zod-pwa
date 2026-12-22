// Jev composes a component for the chat from a few words: "ask me my name and age", "show my messages by day". It cannot write free-form UI, and it does
// not need to: it answers typed questions on the Decisions API (which component, what each field asks and of what type, which data and how it is drawn),
// and the answers are put together into a spec from the catalog (shared/ui-spec.js). The spec is checked before it leaves: what does not fit is dropped.

import { composeSpec, specFromAnswers, uiQuestion } from '../../shared/ui-questions.js'
import { agentConfig, decisionApiOf, decisionConfig } from './provider.js'

export { specFromAnswers, uiQuestion }

/** GET /api/ui?words=…: asks the decision model (or the linked one, when it is on the Decisions API); the key stays on this computer. */
export async function uiAnswer(req, settings, { fetchImpl = fetch } = {}) {
  const words = (new URL(req.url).searchParams.get('words') || '').trim()
  return composeFromWords(words, settings, { fetchImpl })
}

/** A component for what the person (or an agent) said to ask or show, built by the decision model: { ok, spec, model } or { ok: false, error }. */
export async function composeFromWords(words, settings, { fetchImpl = fetch } = {}) {
  if (!words) return { ok: false, error: 'say what to ask or show' }
  const cfg = decisionConfig(settings) || agentConfig(settings)
  if (!cfg.ready) return { ok: false, error: `no model is ready: ${cfg.reason}` }
  if ((await decisionApiOf(cfg, settings)) !== 'decisions')
    return {
      ok: false,
      error: 'the model is not on the Decisions API: choose one (typesafe/jev) in Settings > Decision model',
    }
  const post = async (body) => {
    const res = await fetchImpl(`${String(cfg.baseUrl).replace(/\/+$/, '')}/decisions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(25000),
    })
    const out = await res.text()
    if (!res.ok) throw new Error(`the model answered ${res.status}: ${out.slice(0, 160)}`)
    return JSON.parse(out)
  }
  try {
    const spec = await composeSpec(post, words, cfg.model)
    return spec
      ? { ok: true, words, model: cfg.model, spec }
      : { ok: false, error: 'the model did not make a component from that: say what to ask or show' }
  } catch (e) {
    return { ok: false, error: String(e?.message || e).slice(0, 160) }
  }
}
