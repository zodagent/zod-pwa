// ── The StateView: what a policy sees ───────────────────────────────────────────────────────────────────────────────
// Built by the engine from the journal and the environment, never by the model. Small on purpose: a decision model reads this, not the whole
// transcript. Everything is clipped, so the view stays about the same size however long the run is.
const clip = (s, n) => {
  s = String(s ?? '')
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}

const gistOf = (e) => {
  if (e.kind === 'act') return `${e.capability} ${clip(JSON.stringify(e.args ?? {}), 80)}`
  if (e.kind === 'result')
    return `${e.ok ? 'ok' : 'failed'}${e.interrupted ? ' (interrupted)' : ''}: ${clip(e.text, 120)}`
  if (e.kind === 'decide') return `${e.decision?.op}${e.decision?.why ? ` - ${clip(e.decision.why, 60)}` : ''}`
  if (e.kind === 'message')
    return `${e.message?.role}: ${clip(typeof e.message?.content === 'string' ? e.message.content : '', 120)}`
  return e.kind
}

// what the engine is holding for the next decision: an answer a specialist wrote (not yet said)
const lastOf = (entries) => {
  const e = [...entries].reverse().find((x) => x.kind === 'result' || x.kind === 'obs')
  return e
    ? {
        ok: !!e.ok,
        kind: e.kind === 'obs' ? e.op : 'act',
        untrusted: !!e.untrusted,
        interrupted: !!e.interrupted,
        text: clip(e.text, 300),
      }
    : null
}
function pendingOf(entries) {
  const out = { answer: false }
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]
    if (e.kind === 'act' || e.kind === 'final' || (e.kind === 'message' && e.message.role === 'user')) break
    if (e.kind === 'obs' && e.op === 'generate' && e.role === 'answer' && e.ok && !out.answer) out.answer = true
  }
  return out
}

/**
 * @param {{ routines?: string[], objective: string, mode?: object, budget?: object, entries?: object[], shortlist?: object[], pending?: object, context?: object, last?: number }} p
 */
export function buildStateView({
  objective,
  mode = {},
  budget = {},
  entries = [],
  shortlist = [],
  pending = {},
  context = {},
  last = 8,
  routines = [],
}) {
  const history = entries
    .filter((e) => ['act', 'result', 'decide', 'message', 'obs'].includes(e.kind))
    .slice(-last)
    .map((e) => ({ seq: e.seq, kind: e.kind, gist: gistOf(e) }))
  // What changes least comes first, so a provider that caches the start of the input (cached_tokens) reuses it from one cycle to the next
  return {
    objective: clip(objective, 1500),
    shortlist: shortlist.slice(0, 8).map((c) => ({ id: c.id, summary: clip(c.summary, 120), risk: c.risk || '' })),
    routines: routines.slice(0, 60).map(String),
    mode: {
      attended: !!mode.attended,
      planMode: !!mode.planMode,
      readOnly: !!mode.readOnly,
      yolo: !!mode.yolo,
      source: String(mode.source || ''),
    },
    turn: entries.filter((e) => e.kind === 'message' && e.message.role === 'user').length,
    history,
    last: lastOf(entries),
    pending: { ...pendingOf(entries), ...pending },
    budget: { callsLeft: budget.callsLeft ?? null },
    context: { tokens: context.tokens ?? 0, window: context.window ?? 0 },
  }
}
