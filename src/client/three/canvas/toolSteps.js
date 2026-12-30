// A reply's tool rows folded into steps: each call takes the decisions that led to it (System 1 chooses, System 2 writes the arguments),
// and steps that are the same call one after another become ONE line with a count. Pure (no drawing), so it can be tested.

/**
 * @param {any[]} list the reply's rows, in order
 * @param {(r: any) => { kind: string, verb: string, subj: string }} verbOf
 * @returns {({ type: 'row', index: number, decisions: number[] } | { type: 'decided', verb: string, subj: string, decisions: number[] } | { type: 'group', start: number, count: number, verb: string, subj: string, kind: string, steps: { tool: number, decisions: number[] }[] })[]}
 */
export function foldSteps(list, verbOf) {
  const steps = []
  let pend = []
  list.forEach((r, i) => {
    const tv = verbOf(r)
    if (tv.kind === 'decision') pend.push(i)
    else {
      steps.push({ decisions: pend, tool: i, tv, sig: `${r.args?.tool || r.name}|${tv.verb}` })
      pend = []
    }
  })
  if (pend.length) steps.push({ decisions: pend, tool: -1, tv: null, sig: 'decisions' })
  const out = []
  for (let k = 0; k < steps.length; ) {
    let e = k + 1
    while (e < steps.length && steps[e].sig === steps[k].sig && steps[k].tool >= 0) e++
    const run = steps.slice(k, e)
    k = e
    const first = run[0]
    if (!first.tv) {
      // decisions with no call after them: the reply being written, or the last choices before it
      const writing = first.decisions.some((i) => /^Writing the reply/.test(String(list[i].args?.decision || '')))
      out.push({
        type: 'decided',
        verb: writing ? 'Wrote the reply' : 'Decided how to answer',
        subj: '',
        decisions: first.decisions,
      })
      continue
    }
    // one call is one line (with the decisions that led to it folded under it); the same call again and again is one line with a count that opens to its calls
    if (run.length === 1) {
      out.push({ type: 'row', index: first.tool, decisions: first.decisions })
      continue
    }
    const subjects = [...new Set(run.map((s) => s.tv.subj).filter(Boolean))]
    out.push({
      type: 'group',
      start: first.tool,
      count: run.length,
      verb: first.tv.verb,
      subj:
        subjects.length > 2
          ? `${subjects.slice(0, 2).join(', ')} and ${subjects.length - 2} more`
          : subjects.join(', '),
      kind: first.tv.kind,
      steps: run.map((s) => ({ tool: s.tool, decisions: s.decisions })),
    })
  }
  return out
}

/**
 * The rows inside an opened group, with the System rows that say the same thing merged: "System 1 · chose fs_read" five times is one row with a count of 5
 * (the first one's place, every index kept so each can still be found). The calls themselves are never merged: each has its own input and result.
 * @param {number[]} members
 * @param {(i: number) => { kind: string, verb: string, subj: string }} verbOf
 * @returns {{ i: number, count: number, also: number[] }[]}
 */
export function mergeDecisions(members, verbOf) {
  const seen = new Map()
  const out = []
  for (const i of members) {
    const tv = verbOf(i)
    if (tv.kind !== 'decision') {
      out.push({ i, count: 1, also: [] })
      continue
    }
    const key = `${tv.verb}|${tv.subj}`
    const e = seen.get(key)
    if (e) {
      e.count++
      e.also.push(i)
    } else {
      const row = { i, count: 1, also: [] }
      seen.set(key, row)
      out.push(row)
    }
  }
  return out
}
