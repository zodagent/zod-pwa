// ── When the model fails: say what kind of failure it is, and go on with the next one ──────────────────────────────────
// The default model is a free router that rate-limits, and any address can be down, over capacity or refuse a key. Hermes classifies the error
// and fails over to a backup provider, rotating among several keys; a failed one cools off so the next message does not wait on it again.
//   settings.llmFallbacks  [{ baseUrl?, model?, apiKey? }]  each field left out is the primary's, so { apiKey: "second key" } is key rotation
//                                                           and { model: "other-model" } is a backup model on the same address
// A backup is used only when the failure happened before anything reached the person or any tool ran (the harness throws AgentUnavailable
// there): a half-done answer is never started again on another model, because tools may already have changed something.
import { agentConfig } from './provider.js'

// what a failure message says about the failure; `switch` = another provider or key could help, `wait` = the same one may recover shortly
export function classifyError(message) {
  const m = String(message || '')
  const t = m.toLowerCase()
  if (/\b429\b|rate.?limit|too many requests|quota|requests? per (day|minute)|free.?tier|resource_exhausted/.test(t))
    return { reason: 'rate_limit', switch: true, wait: true }
  if (/\b(401|403)\b|unauthori[sz]ed|invalid.{0,12}(api )?key|incorrect api key|forbidden|permission/.test(t))
    return { reason: 'auth', switch: true, wait: false }
  if (/\b(500|502|503|504|529)\b|overloaded|capacity|bad gateway|service unavailable|temporarily/.test(t))
    return { reason: 'overloaded', switch: true, wait: true }
  if (/\b404\b|model.{0,20}(not found|does not exist|unavailable)|no endpoints found/.test(t))
    return { reason: 'model_not_found', switch: true, wait: false }
  if (
    /econnrefused|econnreset|enotfound|etimedout|fetch failed|network|socket|unreachable|timed? ?out|could not reach/.test(
      t,
    )
  )
    return { reason: 'connection', switch: true, wait: true }
  if (/context.{0,12}(length|window)|maximum context|too many tokens|prompt is too long/.test(t))
    return { reason: 'context_overflow', switch: false, wait: false }
  if (/empty answer|returned no text|no more faux/.test(t)) return { reason: 'empty', switch: true, wait: false }
  return { reason: 'other', switch: false, wait: false }
}

const sig = (c) => [c.baseUrl, c.model, c.apiKey].join('|')
const cooling = new Map() // config signature -> time until it is tried again
const COOLDOWN_MS = {
  rate_limit: 5 * 60000,
  auth: 30 * 60000,
  overloaded: 60000,
  model_not_found: 30 * 60000,
  connection: 30000,
  empty: 60000,
}
const coolOff = (cfg, reason, now = Date.now()) => {
  const ms = COOLDOWN_MS[reason]
  if (ms) cooling.set(sig(cfg), now + ms)
}
const isCooling = (cfg, now = Date.now()) => (cooling.get(sig(cfg)) || 0) > now

// the configs to try, in order: the primary, then each backup (a field a backup leaves out is the primary's)
export function chain(settings = {}) {
  const primary = agentConfig(settings)
  const list = [{ settings, cfg: primary, index: 0 }]
  const extra = Array.isArray(settings.llmFallbacks)
    ? settings.llmFallbacks.filter((x) => x && typeof x === 'object').slice(0, 5)
    : []
  extra.forEach((f, i) => {
    const s = {
      ...settings,
      ...(f.baseUrl ? { llmBaseUrl: f.baseUrl } : {}),
      ...(f.model ? { llmModel: f.model } : {}),
      ...(f.apiKey ? { llmApiKey: f.apiKey } : {}),
      llmFallbacks: [],
    }
    const cfg = agentConfig(s)
    if (cfg.ready && sig(cfg) !== sig(primary)) list.push({ settings: s, cfg, index: i + 1 })
  })
  return list
}
// where to start: the first config that is not cooling off (the primary again once its cooldown has passed); the last one when all are
export function startAt(settings, now = Date.now()) {
  const c = chain(settings)
  return Math.max(
    0,
    c.findIndex((x) => !isCooling(x.cfg, now)),
  )
}
// after config `index` failed with `message`: the next to try, or null. Marks the failed one as cooling.
export function nextAfter(settings, index, message, now = Date.now()) {
  const c = chain(settings),
    kind = classifyError(message)
  if (c[index]) coolOff(c[index].cfg, kind.reason, now)
  if (!kind.switch) return null
  for (let i = index + 1; i < c.length; i++) if (!isCooling(c[i].cfg, now)) return { ...c[i], failedWith: kind.reason }
  return null
}

/**
 * A free or busy provider often says "rate limited" or "overloaded" for a few seconds and then answers. With no backup configured the first such answer used
 * to be the end of the turn ("I could not finish this: 429"); now the same call is tried again twice, after a short wait, before anything is said. Only a failure
 * that happened before anything reached the person or any tool ran gets here (AgentUnavailable), so nothing is ever done twice. Says whether to try again.
 */
export async function pauseForRetry(message, tried, waits = [2500, 9000]) {
  if (tried >= waits.length || DAILY.test(String(message)) || !classifyError(message).wait) return false
  await new Promise((r) => setTimeout(r, waits[tried]))
  return true
}

const DAILY = /per-day|free-models-per-day/i
/** What to say to the person about a model error: a used-up daily limit says what it is and what to do, not a block of JSON. */
export function sayModelError(message) {
  const m = String(message || '')
  if (DAILY.test(m) && /429|rate.?limit/i.test(m))
    return 'the model provider\u2019s free daily limit is used up (a free account gets 50 requests a day; 10 credits on OpenRouter raise it to 1000). Add credits, or set a model of your own in the settings, and ask again'
  return m.slice(0, 300)
}
