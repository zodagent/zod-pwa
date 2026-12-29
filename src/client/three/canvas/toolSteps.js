// A reply's tool rows folded into steps: each call takes the decisions that led to it (System 3 continues, System 1 chooses, System 2 writes the arguments),
// and steps that are the same call one after another become ONE line with a count. Pure (no drawing), so it can be tested.

/**
 * @param {any[]} list the reply's rows, in order
 * @param {(r: any) => { kind: string, verb: string, subj: string }} verbOf
 * @returns {({ type: 'row', index: number } | { type: 'group', start: number, members: number[], count: number, verb: string, subj: string, kind: string })[]}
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
    const members = run.flatMap((s) => [...s.decisions, ...(s.tool >= 0 ? [s.tool] : [])])
    if (run.length === 1 && run[0].tool >= 0 && !run[0].decisions.length) {
      out.push({ type: 'row', index: run[0].tool })
      continue
    }
    if (!run[0].tv) {
      // decisions with no call after them: the reply being written, or the last choices before it
      const writing = members.some((i) => /^Writing the reply/.test(String(list[i].args?.decision || '')))
      out.push({
        type: 'group',
        start: members[0],
        members,
        count: members.length,
        verb: writing ? 'Wrote the reply' : 'Decided',
        subj: writing ? '' : `${members.length} ${members.length === 1 ? 'thing' : 'things'}`,
        kind: 'decision',
      })
      continue
    }
    const subjects = [...new Set(run.map((s) => s.tv.subj).filter(Boolean))]
    out.push({
      type: 'group',
      start: members[0],
      members,
      count: run.length,
      verb: run[0].tv.verb,
      subj: subjects.join(', '),
      kind: run[0].tv.kind,
    })
  }
  return out
}

/**
 * The rows inside an opened group, with the System rows that say the same thing merged: "Zod System 3 · continue" five times is one row with a count of 5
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
