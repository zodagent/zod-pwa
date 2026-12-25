// Reading a decision's one line of text as labelled fields (pure: no drawing, so it can be tested).
const TIME = /^\d+(\.\d+)?\s?(ms|s)$/

/** Who a decision row is about: the small network on this device ('local'), the chat model's own work ('chat': writing the reply or a call's arguments, its timing), the harness's
 * own summary ('zod'), or the decision model, an API ('decision'). */
export function sourceOf(a) {
  if (a.local) return 'local'
  const t = String(a.decision == null ? '' : a.decision)
  if (/^The whole reply took/.test(t)) return 'zod'
  if (['Timed', 'Pinned'].includes(a.verb) || /^Writing the (reply|arguments)/.test(t)) return 'chat'
  return 'decision'
}

const WHO = { decision: 'Decision model', local: 'Local model', chat: 'Chat model', zod: 'Zod' }

/** The label and subject a decision row shows: "Decision model chose memory_recall", "Local model continue", "Chat model writing the reply: ...". */
export function decisionHead(a) {
  const src = sourceOf(a)
  const text0 = String(a.decision == null ? '' : a.decision).split('\n')[0]
  if (src === 'local')
    return { verb: WHO.local, subj: text0.replace(/^Local model: /, '').split(' | ')[0], src, local: true }
  const chose = /^Chose ([^:]+):/.exec(text0)
  if (src === 'decision' && chose && !a.verb)
    return { verb: WHO.decision, subj: `chose ${chose[1].replace(/^to /, '')}`, src }
  return { verb: WHO[src], subj: text0.replace(/^Chose to /, ''), src }
}

/** A decision's line as labelled fields: [key, value] pairs. "Chose X: model: a 84% · b 9% | done 0% · stuck 1% · 936 ms" has a model, odds, what it judged and a time. */
export function parseDecision(raw, src = 'decision') {
  const line = String(raw == null ? '' : raw).split('\n')[0]
  if (line.startsWith('Local model: ')) {
    const [act, margin, did, took] = line.slice(13).split(' | ')
    return [
      ['by', 'Local model, on this device'],
      ['chose', act],
      ['margin', String(margin || '').replace(/^margin /, '')],
      ['status', did || ''],
      ['took', took || ''],
    ]
  }
  const [head, tail] = line.split(' | ')
  const m = /^Chose (.+?): ([^:]+): (.*)$/.exec(head)
  if (!m)
    return [
      ['by', src === 'chat' ? 'Chat model (the LLM)' : 'Zod'],
      ['what', line],
    ]
  const judged = (tail || '').split(' · ')
  const took = judged.length && TIME.test(judged.at(-1)) ? judged.pop() : ''
  const rows = [
    ['by', `Zod's decision model ${m[2]}`],
    ['chose', m[1].replace(/^to /, '')],
    ['odds', m[3].split(' · ').join('   ')],
  ]
  if (judged.length) rows.push(['judged', judged.join('   ')])
  if (took) rows.push(['took', took])
  return rows
}

/** What each source did in a run: [{ src, n, ms }] for the decision model, the local model, the chat model and the tools, in that order (only those that did something). */
export function sourcesOf(list) {
  const by = new Map()
  for (const r of list) {
    const src = r.name === 'decision' ? sourceOf(r.args || {}) : 'tool'
    if (src === 'zod') continue
    const e = by.get(src) || { src, n: 0, ms: 0 }
    e.n++
    e.ms += Number(r.durationMs) || 0
    by.set(src, e)
  }
  return ['decision', 'local', 'chat', 'tool'].filter((k) => by.has(k)).map((k) => by.get(k))
}
