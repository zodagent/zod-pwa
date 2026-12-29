// Outcomes: what happened BECAUSE of each decision, so a controller can be trained and judged on real runs (research/full-harness/MODEL_CONTROL_ARCHITECTURE.md §8, and
// TRAINING_AND_EVALUATION.md §2). The cycle row says what was known and what was chosen; an `outcome` row, noted when the next cycle begins (or the run ends), says what came of
// it: whether the step ran, whether it worked, whether it brought something new, how long it took, and what was chosen next. A `run` row says how the whole run went. All numbers: a
// run is named by hashes of its chat id, its part label and its start second (so two turns of one chat, or two parts of one plan, are two runs), never by anything the person typed.
// Nothing here changes a run: the host calls it inside a try, and a run that cannot be noted is still a run.
import { hash } from './state-store.js'

/** The run's own notebook: when it began, its previous decision, and counts. Hidden from enumeration so a run can still be cloned. */
export function ledgerOf(run, now = Date.now()) {
  if (!run.ledger)
    Object.defineProperty(run, 'ledger', {
      value: { start: now, prev: null, cycles: 0, ctls: 0, lastOp: -1 },
      enumerable: false,
      writable: true,
    })
  return run.ledger
}

/** The three numbers that name a run in every row. */
export function runKey(run, now = Date.now()) {
  const l = ledgerOf(run, now)
  return { rn: hash(run.st?.runId ?? ''), rl: hash(run.st?.label ?? ''), rs: Math.floor(l.start / 1000) }
}

/** What came of the previous decision, seen from `now`: `nxt` is the operation chosen next, or -1 when the run ended. */
function outcomeRow(run, l, nxt, now) {
  const p = l.prev
  const ran = run.history.length - p.hlen // tool results that followed it (a call, a consulted step, a retry)
  const fact = ran > 0 ? run.state?.latest?.() : null
  return {
    ...runKey(run, now),
    step: p.step,
    op: p.op,
    ctl: p.ctl, // 0: the decision model's choice stood; 1..6: System 3 took over (policy-host.js, steer.js)
    ran,
    ok: ran > 0 ? (run.last?.ok ? 1 : 0) : -1, // -1: nothing ran
    len: ran > 0 ? (run.last?.text?.length ?? 0) : 0,
    chg: fact ? fact.changed : -2, // 1 the same call gave a different result than last time, 0 the same, -1 no earlier call to compare, -2 nothing ran
    dt: now - p.t,
    nxt,
  }
}

/**
 * Called once per cycle, after the cycle's own note: settles the PREVIOUS decision (its outcome row, or null for the first cycle) and remembers this one.
 * @param {{ history: any[], last?: any, state?: any }} run
 */
export function turn(run, step, op, ctl = 0, now = Date.now()) {
  const l = ledgerOf(run, now)
  const out = l.prev ? outcomeRow(run, l, op, now) : null
  l.prev = { step, op, ctl, t: now, hlen: run.history.length }
  l.cycles++
  l.lastOp = op
  if (ctl) l.ctls++
  return out
}

/** The loop is over: [[kind, row], ...] — the last decision's outcome (nothing was chosen after it) and the run's own row. */
export function finish(run, now = Date.now()) {
  const l = ledgerOf(run, now)
  const rows = []
  if (l.prev) rows.push(['outcome', outcomeRow(run, l, -1, now)])
  l.prev = null
  const mine = run.history.slice(run.before)
  const plan = run.st?.plan?.of > 0 ? run.st.plan : null
  rows.push([
    'run',
    {
      ...runKey(run, now),
      dep: run.depth,
      steps: l.cycles,
      secs: Math.round((now - l.start) / 100) / 10,
      model: (run.st?.times || []).length, // model requests of the whole turn so far (parts of a plan share the count)
      calls: mine.length,
      fails: mine.filter((h) => h.gist.includes('-> failed')).length,
      ctls: l.ctls,
      lastOp: l.lastOp,
      budget: run.budget?.over?.(run.st, run.step ?? 0) ? 1 : 0, // the run ran out of budget (it was stopped, not finished)
      pk: plan ? 1 : 0,
      pd: plan ? plan.done / plan.of : 0,
    },
  ])
  return rows
}

const KINDS = new Set(['cycle', 'outcome', 'run', 'gate'])

/**
 * The rows of the notes joined into episodes, for a lab: [{ key, steps: [{ cycle, outcome, gates }], run }], one per run, steps in order. A cycle with no outcome row (the page was closed
 * mid-run, or the run was stopped by the person) has `outcome: null`; a run with no `run` row has `run: null`. Rows from before outcomes existed have no run key and are skipped.
 */
export function episodesOf(rows) {
  const by = new Map()
  for (const r of rows) {
    if (!KINDS.has(r.k) || r.rn === undefined) continue
    const key = `${r.rn}:${r.rl}:${r.rs}`
    const e = by.get(key) || { key, cycles: [], outcomes: new Map(), gates: new Map(), run: null }
    if (r.k === 'cycle') e.cycles.push(r)
    else if (r.k === 'outcome') e.outcomes.set(r.step, r)
    else if (r.k === 'gate')
      e.gates.set(r.step, [...(e.gates.get(r.step) ?? []), r]) // a step may call several tools
    else e.run = r
    by.set(key, e)
  }
  return [...by.values()].map((e) => ({
    key: e.key,
    steps: e.cycles
      .sort((a, b) => a.step - b.step)
      .map((cycle) => ({ cycle, outcome: e.outcomes.get(cycle.step) ?? null, gates: e.gates.get(cycle.step) ?? [] })),
    run: e.run,
  }))
}

/**
 * How much of the harness's step-level control System 3 had, from the notes (the measure behind "System 3 should run the harness"): of the cycles that carry a run key, how many
 * were decided by System 3 (it took over: ended the run, handed the step on, retried, waited, switched, escalated), by System 2 (the chat model was consulted for the step) and by
 * System 1 (the decision model's choice stood). Also what a run costs in model requests. Only step-level decisions are counted: the words and tool arguments the chat model writes, and
 * the gate (code and the person), are not harness control and are not in the denominator.
 * @param {Record<string, any>[]} rows
 */
export function coverageOf(rows) {
  const cycles = rows.filter((r) => r.k === 'cycle' && r.rn !== undefined)
  const by = { system3: 0, system2: 0, system1: 0 }
  for (const c of cycles) by[(c.ctl ?? 0) > 0 ? 'system3' : c.op === 4 ? 'system2' : 'system1']++
  const runs = rows.filter((r) => r.k === 'run' && r.dep === 0)
  const per = (key) => (runs.length ? runs.reduce((s, r) => s + (r[key] || 0), 0) / runs.length : null)
  return {
    decisions: cycles.length,
    ...by,
    system3Share: cycles.length ? by.system3 / cycles.length : null,
    runs: runs.length,
    modelRequestsPerRun: per('model'),
    stepsPerRun: per('steps'),
    toolCallsPerRun: per('calls'),
  }
}
