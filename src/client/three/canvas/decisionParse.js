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

// The three layers, named from dual-process theory (see research/NAMING.md), each with Zod's name on it: System 1 (the decision model: fast, learned, intuitive choices), System 2 (the chat model,
// an LLM: slow, deliberate language) and System 3 (the small network on this device: metacognition, it watches and arbitrates which system handles a step).
const WHO = { decision: 'Zod System 1', local: 'Zod System 3', chat: 'Zod System 2', zod: 'Zod' }
const LOCAL_LINE = /^(System 3|System 0|Local model): / // the older names of the same line are still read

/** The label and subject a decision row shows: "Zod System 1 chose memory_recall", "Zod System 3 continue", "Zod System 2 writing the reply: ...". */
export function decisionHead(a) {
  const src = sourceOf(a)
  const text0 = String(a.decision == null ? '' : a.decision).split('\n')[0]
  if (src === 'local') return { verb: WHO.local, subj: text0.replace(LOCAL_LINE, '').split(' | ')[0], src, local: true }
  const chose = /^Chose ([^:]+):/.exec(text0)
  if (src === 'decision' && chose && !a.verb)
    return { verb: WHO.decision, subj: `chose ${chose[1].replace(/^to /, '')}`, src }
  return { verb: WHO[src], subj: text0.replace(/^Chose to /, ''), src }
}

/** The options and their odds, the chosen one not listed twice: "a 95% · a 95% · b 3%" reads "a 95% · b 3%". */
const oddsOf = (text) => {
  const o = text.split(' · ')
  return (o[0] === o[1] ? o.slice(1) : o).join(' · ')
}

/** A decision's line as labelled fields: [key, value] pairs. "Chose X: model: a 84% · b 9% | done 0% · stuck 1% · 936 ms" has a model, odds, what it judged and a time. */
export function parseDecision(raw, src = 'decision') {
  const line = String(raw == null ? '' : raw).split('\n')[0]
  if (LOCAL_LINE.test(line)) {
    const [act, margin, did, took] = line.replace(LOCAL_LINE, '').split(' | ')
    return [
      ['by', 'Zod System 3 · the metacognitive network, on this device'],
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
      ['by', src === 'chat' ? 'Zod System 2 · the chat model (an LLM)' : 'Zod'],
      ['what', line],
    ]
  const judged = (tail || '').split(' · ')
  const took = judged.length && TIME.test(judged.at(-1)) ? judged.pop() : ''
  const rows = [
    ['by', `Zod System 1 · the decision model ${m[2]}`],
    ['chose', m[1].replace(/^to /, '')],
    ['odds', oddsOf(m[3])],
  ]
  if (judged.length) rows.push(['judged', judged.join(' · ')])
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
  return ['decision', 'chat', 'local', 'tool'].filter((k) => by.has(k)).map((k) => by.get(k))
}
