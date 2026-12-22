// The models a provider offers, for Settings: asked of the server (which holds the key) when the address or key changes and at most every two
// minutes, free ones first. `which` is the linked model ('llm') or the decision model ('decision'). An empty list (no key yet, an unreachable
// address, a server that does not list models) leaves the plain Model field in place, and `modelStatus` says why.
import { dirty, st } from './appState.js'
import { G } from './shared.js'

const M = {}
const free = (id) => (/(^|\/)free$|:free$/.test(id) ? 1 : 0)
const slot = (which) => (M[which] ||= { list: [], sig: null, state: 'idle', err: '', at: 0 })

const sigOf = (which, S) =>
  which === 'decision'
    ? `${S.decisionBaseUrl || ''}|${S.decisionApiKey ? 'key' : 'nokey'}|${S.decisionBaseUrl ? '' : `${S.llmBaseUrl || ''}|${S.llmApiKey ? 'key' : 'nokey'}`}`
    : `${S.llmBaseUrl || ''}|${S.llmApiKey ? 'key' : 'nokey'}`

/** Ask again now (the Test button). */
export function refreshModels(which = 'llm') {
  slot(which).at = 0
  slot(which).sig = null
  dirty()
}

/** How the last ask went: 'idle' | 'loading' | 'ok' | 'error', and the provider's own words for an error. */
export const modelStatus = (which = 'llm') => {
  const m = slot(which)
  return { state: m.state, err: m.err, count: m.list.length }
}

export function modelChoices(which = 'llm') {
  if (!G.LIVE) return []
  const m = slot(which)
  const sig = sigOf(which, st.settings)
  if (m.state !== 'loading' && (sig !== m.sig || Date.now() - m.at > 120000)) {
    m.sig = sig
    m.state = 'loading'
    m.at = Date.now()
    Promise.resolve(G.liveSyncSettings?.(true)) // the server asks with what is saved
      .catch(() => {})
      .then(() => G.LIVE.models(which))
      .then(
        (r) => {
          m.list = r?.ok ? (which === 'decision' ? [...r.models] : [...r.models].sort((a, b) => free(b) - free(a))) : [] // the decision list is already in the order wanted: decisions models first
          m.err = r?.ok ? '' : r?.error || ''
          m.state = r?.ok ? 'ok' : 'error'
          dirty()
        },
        () => {
          m.state = 'error'
          m.list = []
          dirty()
        },
      )
  }
  return m.list
}

// Who writes the words (the linked model, or the free router when the linked one only answers on the Decisions API): asked of the server, kept a minute.
const W = { name: '', sig: null, at: 0, loading: false }
export function writerName() {
  if (!G.LIVE) return ''
  const pick = st.model || ''
  const sig = `${st.settings.llmBaseUrl || ''}|${st.settings.llmModel || ''}|${pick}|${st.settings.decisionWriter || ''}`
  if (!W.loading && (sig !== W.sig || Date.now() - W.at > 60000)) {
    W.sig = sig
    W.at = Date.now()
    W.loading = true
    Promise.resolve(G.liveSyncSettings?.(true))
      .catch(() => {})
      .then(() => G.LIVE.models('writer', pick))
      .then(
        (r) => {
          W.name = r?.ok ? r.writer || '' : ''
          W.loading = false
          dirty()
        },
        () => {
          W.loading = false
        },
      )
  }
  return W.name
}
