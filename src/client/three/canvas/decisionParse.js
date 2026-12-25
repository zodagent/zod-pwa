// Reading a decision's one line of text as labelled fields (pure: no drawing, so it can be tested).
const TIME = /^\d+(\.\d+)?\s?(ms|s)$/

/** The verb and subject a decision row shows: "Zod chose memory_recall", "Zod consulted ...", "Zod pinned ...". */
export function decisionHead(a) {
  const text0 = String(a.decision == null ? '' : a.decision).split('\n')[0]
  if (a.local) return { verb: 'Local model', subj: text0.replace(/^Local model: /, '').split(' | ')[0], local: true } // the small network on this device, not the decision model
  const chose = /^Chose ([^:]+):/.exec(text0)
  if (!a.verb && chose) return { verb: 'Zod chose', subj: chose[1].replace(/^to /, '') }
  return { verb: `Zod ${String(a.verb || 'decided').toLowerCase()}`, subj: text0.replace(/^Chose to /, '') }
}

/** A decision's line as labelled fields: [key, value] pairs. "Chose X: model: a 84% · b 9% | done 0% · stuck 1% · 936 ms" has a model, odds, what it judged and a time. */
export function parseDecision(raw) {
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
      ['by', 'Zod'],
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
