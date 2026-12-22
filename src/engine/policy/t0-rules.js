// ── Hard limits, not intelligence ────────────────────────────────────────────────────────────────────────────────────
// Everything about what to do is the decision model's. These are only the stops that must hold whatever it says: the run was stopped, or it
// keeps asking for calls after the budget refused them.
// A backstop, not the judgment: the decision model decides when the work is going in circles (the `stuck` question), and this only stops a run that keeps repeating a step four times regardless.
function repeating(entries) {
  const since = entries.findLastIndex(
    (e) => e.kind === 'message' && e.message.role === 'user' && typeof e.message.content === 'string',
  )
  const acts = new Map(entries.filter((e) => e.kind === 'act').map((e) => [e.callId, e]))
  const done = entries.slice(since + 1).filter((e) => e.kind === 'result' && e.ok && acts.get(e.callId))
  const last = done.at(-1) && acts.get(done.at(-1).callId)
  if (!last) return false
  const same = done.filter(
    (e) =>
      acts.get(e.callId).capability === last.capability &&
      JSON.stringify(acts.get(e.callId).args) === JSON.stringify(last.args),
  )
  return same.length >= 4
}

export function t0(state, { aborted = false, entries = [] } = {}) {
  if (aborted) return { op: 'finish', status: 'blocked', say: '', why: 'stopped', confidence: 1 }
  if (state.budget.callsLeft !== null && state.budget.callsLeft < -3)
    return {
      op: 'finish',
      status: 'blocked',
      say: 'This turn used all its calls. Say what is done and what is not.',
      why: 'budget spent',
      confidence: 1,
    }
  if (repeating(entries))
    return {
      op: 'generate',
      role: 'answer',
      brief: 'Say what was done and what it returned, in a few lines, evidence first, and anything not done and why.',
      why: 'the same step succeeded four times: it is reported, not repeated',
      confidence: 1,
    }
  return null
}
