import { shortModel } from './stamp.js'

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

const secs = (t) => String(t || '').trim()
/** "799 ms" -> "0.8 s": a time as a person says it. */
const said = (t) => {
  const m = /^(\d+(?:\.\d+)?)\s?(ms|s)$/.exec(secs(t))
  if (!m) return secs(t)
  const ms = m[2] === 's' ? Number(m[1]) * 1000 : Number(m[1])
  if (!ms) return '' // a time of nothing is not worth saying
  return ms < 1000
    ? `${ms < 10 ? Number(ms.toFixed(1)) : Math.round(ms)} ms`
    : `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0).replace(/\.0$/, '')} s`
}

const inTime = (took) => (took && said(took) ? ` in ${said(took)}` : '')

// who is named in a sentence: the model's short name when the row says it, else the plain role
const decider = (a) => shortModel(modelOf(a, 'decision')) || 'The decision model'
const writer = (a) => shortModel(a.models?.chat || '') || 'The chat model'

function localSentence(line, a) {
  const [act, margin, , took] = line.replace(LOCAL_LINE, '').split(' | ')
  const sure = Number(String(margin || '').replace(/^margin /, ''))
  return `Zod System 3${a.v ? ` (v ${a.v})` : ''} said “${act || 'continue'}”${Number.isFinite(sure) && margin ? ` (margin ${sure})` : ''}${inTime(took)}`
}

function chatSentence(line, a) {
  const args = /^Writing the arguments of ([\w.-]+)(?:: .*whole answer in ([\d.]+ ?m?s))?/.exec(line)
  if (args) return `${writer(a)} wrote the arguments of ${args[1]}${inTime(args[2])}`
  const rep = /^Writing the reply(?:: .*whole answer in ([\d.]+ ?m?s))?/.exec(line)
  return rep ? `${writer(a)} wrote the reply${inTime(rep[1])}` : line.replace(/^Pinned /, '')
}

function deciderSentence(line, a) {
  const consult = /^Consulting the chat model for (?:one step|the arguments of ([\w.-]+))/.exec(line)
  if (consult) {
    const who = a.models?.chat ? shortModel(a.models.chat) : 'the chat model'
    return consult[1]
      ? `${decider(a)} asked ${who} to write the arguments of ${consult[1]}`
      : `${decider(a)} asked ${who} for one step`
  }
  const [head, tail] = line.split(' | ')
  const m = /^Chose (.+?): ([^:]+): (.*)$/.exec(head)
  if (!m)
    return /^Not sure/.test(line) ? `${decider(a)} was not sure, so it looked again` : line.replace(/^Chose to /, '')
  const what = m[1].replace(/^to /, ''),
    pct = new RegExp(`${what.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} (\\d+)%`).exec(m[3])?.[1],
    took = (tail || '').split(' · ').at(-1)
  const verb =
    what === 'answer' || what === 'finish' ? `${decider(a)} chose to ${what}` : `${decider(a)} picked ${what}`
  return `${verb}${pct ? ` (${pct}% sure)` : ''}${TIME.test(took || '') ? inTime(took) : ''}`
}

/**
 * One decision as one plain sentence that starts with who made it, for the "How it was decided" list: { text, src }.
 * "Chose browser_batch: typesafe/jev-1.16: browser_batch 56% · ... | ... · 799 ms" reads "jev-1.16 picked browser_batch (56% sure) in 799 ms".
 */
export function plainDecision(a) {
  const src = sourceOf(a),
    line = String(a.decision == null ? '' : a.decision).split('\n')[0]
  if (src === 'local') return { src, text: localSentence(line, a) }
  if (src === 'zod') return { src, text: line }
  if (src === 'chat') return { src, text: chatSentence(line, a) }
  return { src, text: deciderSentence(line, a) }
}

/** The numbers behind a decision, as short "label value" lines for the Details fold (the odds, what it judged, the margin); nothing that only names who did it. */
export function decisionDetails(a) {
  return parseDecision(a.decision, sourceOf(a), a)
    .filter(([k, v]) => v && !['by', 'took', 'chose', 'what'].includes(k))
    .map(([k, v]) => `${k}  ${v}`)
}
