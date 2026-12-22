// ── A decision of the decision model, in plain words, for the chat ──────────────────────────────────────────────────────────────────────
// The loop records each decision (tier, op, why, confidence). The chat shows it as a row of the reply's steps: what was chosen, how sure, how long.
// Pure: the decision in, a line and its detail out.
const PCT = (c) => (Number.isFinite(c) ? ` · ${Math.round(c * 100)}%` : '')
const TIER = { T0: 'rules', T1: 'decision model' }

/** `{ line, detail }`: the line is short ("Chose zod_setting · 92%"); the detail has the reason and the tier. */
export function sayDecision({ tier, op, why, confidence, calls, for: target, role } = {}) {
  const what =
    op === 'act' || op === 'observe'
      ? `use ${(calls || []).join(', ') || 'a tool'}`
      : op === 'construct'
        ? `use ${target || 'a tool'}`
        : op === 'generate'
          ? role === 'answer'
            ? 'write the answer'
            : role === 'author'
              ? 'write a routine'
              : role === 'reason'
                ? 'think it through'
                : `have it written (${role || 'text'})`
          : op === 'ask'
            ? 'ask you'
            : op === 'finish'
              ? 'finish: the work is done'
              : String(op || 'continue')
  const detail = [
    `Chose to ${what}.`,
    why ? `Why: ${why}` : '',
    `Decided by: ${TIER[tier] || tier || 'the policy'}${PCT(confidence)}`,
  ]
    .filter(Boolean)
    .join('\n')
  return { line: `Chose to ${what}${PCT(confidence)}`, detail }
}

/** A decision as a row of the reply's steps. */
export function paintDecision(paint, d) {
  const { line, detail } = sayDecision(d)
  paint.decision(d.id, line, detail, d.ms)
}
