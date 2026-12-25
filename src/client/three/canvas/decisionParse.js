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

// The three layers, named from dual-process theory (see research/NAMING.md). System 1 (the decision model: fast, learned, intuitive choices) and System 2 (the chat model, an LLM: slow, deliberate
// language) are other people's models and are shown by their own names, with no Zod on them; System 3 (the small network on this device: metacognition, it watches and arbitrates which system
// handles a step) is Zod's own model and is shown as "Zod System 3" with its version.
const WHO = { decision: 'System 1', local: 'Zod System 3', chat: 'System 2', zod: 'Zod' }
const LOCAL_LINE = /^(System 3|System 0|Local model): / // the older names of the same line are still read

/** The model behind a row: the reply's real model name when the hub stamped it, else (for a decision line) the name inside the text, else nothing. For System 3, its version. */
export function modelOf(a, src = sourceOf(a)) {
  if (src === 'local') return a.v ? `v ${a.v}` : ''
  if (src === 'zod') return ''
  const named = a.models?.[src === 'decision' ? 'decision' : 'chat']
  if (named) return String(named)
  return src === 'decision' ? (/^Chose .+?: ([^:]+): /.exec(String(a.decision))?.[1] ?? '') : ''
}

/** The label and subject a decision row shows: "System 1 · typesafe/jev-1.16  chose memory_recall", "Zod System 3 · v e250e613  continue", "System 2 · openrouter/free  writing the reply: ...". */
export function decisionHead(a) {
  const src = sourceOf(a)
  const text0 = String(a.decision == null ? '' : a.decision).split('\n')[0]
  const model = modelOf(a, src)
  const verb = model ? `${WHO[src]} · ${model}` : WHO[src]
  if (src === 'local') return { verb, subj: text0.replace(LOCAL_LINE, '').split(' | ')[0], src, local: true }
  const chose = /^Chose ([^:]+):/.exec(text0)
  if (src === 'decision' && chose && !a.verb) return { verb, subj: `chose ${chose[1].replace(/^to /, '')}`, src }
  return { verb, subj: text0.replace(/^Chose to /, ''), src }
}

/** The options and their odds, the chosen one not listed twice: "a 95% · a 95% · b 3%" reads "a 95% · b 3%". */
const oddsOf = (text) => {
  const o = text.split(' · ')
  return (o[0] === o[1] ? o.slice(1) : o).join(' · ')
}

/** The card of a System 3 row: its version, its choice, its margin, whether it acted and its time. */
function localRows(line, a) {
  const [act, margin, did, took] = line.replace(LOCAL_LINE, '').split(' | ')
  return [
    ['by', 'Zod System 3 · the metacognitive network, on this device'],
    ...(a.v ? [['version', `weights ${a.v}${a.map ? ` · mapping ${a.map}` : ''}`]] : []),
    ['chose', act],
    ['margin', String(margin || '').replace(/^margin /, '')],
    ['status', did || ''],
    ['took', took || ''],
  ]
}

/** A decision's line as labelled fields: [key, value] pairs. "Chose X: model: a 84% · b 9% | done 0% · stuck 1% · 936 ms" has a model, odds, what it judged and a time. `a` is the row's own arguments. */
export function parseDecision(raw, src = 'decision', a = {}) {
  const line = String(raw == null ? '' : raw).split('\n')[0]
  if (LOCAL_LINE.test(line)) return localRows(line, a)
  const [head, tail] = line.split(' | ')
  const m = /^Chose (.+?): ([^:]+): (.*)$/.exec(head)
  if (!m) {
    const model = modelOf(a, src)
    return [
      ['by', src === 'chat' ? `System 2 · the chat model${model ? ` ${model}` : ' (an LLM)'}` : 'Zod'],
      ['what', line],
    ]
  }
  const judged = (tail || '').split(' · ')
  const took = judged.length && TIME.test(judged.at(-1)) ? judged.pop() : ''
  const rows = [
    ['by', `System 1 · the decision model ${a.models?.decision || m[2]}`],
    ['chose', m[1].replace(/^to /, '')],
    ['odds', oddsOf(m[3])],
  ]
  if (judged.length) rows.push(['judged', judged.join(' · ')])
  if (took) rows.push(['took', took])
  return rows
}

/** What each source did in a run: [{ src, n, ms, model }] for the decision model (System 1), the chat model (System 2), the small network (System 3) and the tools, in that order (only those that did something). */
export function sourcesOf(list) {
  const by = new Map()
  for (const r of list) {
    const src = r.name === 'decision' ? sourceOf(r.args || {}) : 'tool'
    if (src === 'zod') continue
    const e = by.get(src) || { src, n: 0, ms: 0, model: '' }
    e.n++
    e.ms += Number(r.durationMs) || 0
    e.model ||= src === 'tool' ? '' : modelOf(r.args || {}, src)
    by.set(src, e)
  }
  return ['decision', 'chat', 'local', 'tool'].filter((k) => by.has(k)).map((k) => by.get(k))
}
