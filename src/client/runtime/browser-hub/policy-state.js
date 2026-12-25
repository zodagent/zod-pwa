// What the harness knows, as the numbers a policy reads. The ONE network was trained on simulated vitals (micro/world.js); the real harness has no such vitals, so each is
// MAPPED from what the harness does record. The mapping is the weakest link of the shadow: every note keeps the raw vector and the mapping version, so a better mapping is a new
// version and old notes are never mixed with new ones. Every value is clipped to 0..1 and rounded, so what is recorded is exactly what the network was given.
//
// Version 1: six of the twelve were stand-ins or zero (see research/OBSERVATION-AUDIT.md).
// Version 2: the provider's slow-downs, the provider's own request times and a plan's finished parts are now real signals; the decision model's "done" estimate is kept BESIDE the
// vitals (in the note), never fed to the network as if it were evidence, because that would make the network echo the judgement it is meant to help replace.
const clip = (x) => Math.max(0, Math.min(1, x))
const round = (x) => Math.round(x * 1000) / 1000

/** Which mapping produced a state. */
export const MAPPING_VERSION = 2
const LIMIT_WINDOW_MS = 60_000 // a provider slow-down counts for this long

/**
 * Where each step vital comes from in the real harness (the simulator's meaning is in micro/world.js). direct: the harness records exactly this. derived: computed from what it
 * records, same meaning. partial: real only in some runs, and a fixed stand-in (or 0) otherwise. proxy: a stand-in with a different meaning.
 */
export const STEP_SOURCES = {
  progress: [
    'partial',
    'a planned run: the share of its parts finished; otherwise steps taken so far, saturating (a proxy: the simulator knows how far the objective is)',
  ],
  errStreak: ['derived', 'failed tool results in a row, from the history'],
  repeats: ['derived', 'the same result again and again, from the history'],
  changed: ['derived', 'the last result differs from the one before, from the history'],
  delta: ['proxy', 'the last step worked, as 0.6; the simulator measures progress made'],
  latency: [
    'derived',
    "how long the provider's last model request took (st.times, kind 'model'); 0 until the first one",
  ],
  limited: ['derived', "the provider's 429 or 503 waits in the last minute, noted by the requester"],
  toolErr: ['direct', 'the last tool result failed'],
  callsUsed: ['derived', 'decisions made so far over the run budget'],
  stepsUsed: ['direct', 'cycle number over the step limit'],
  idle: ['proxy', 'the same as repeats here; the simulator counts steps since progress'],
  evidence: [
    'partial',
    "1 when a plan's parts have all finished, counted by the harness; 0 otherwise, which means NOT KNOWN, not 'not done'",
  ],
}

/** How many times in a row the last step's gist repeats at the end of the history (0 for an empty history). */
export function sameRun(history) {
  let n = 0
  for (let i = history.length - 1; i >= 0 && history[i].gist === history.at(-1).gist; i--) n++
  return n
}

const failedRun = (history) => {
  let n = 0
  for (let i = history.length - 1; i >= 0 && history[i].gist.includes('-> failed'); i--) n++
  return n
}

export const STEP_SLOTS = [
  'progress',
  'errStreak',
  'repeats',
  'changed',
  'delta',
  'latency',
  'limited',
  'toolErr',
  'callsUsed',
  'stepsUsed',
  'idle',
  'evidence',
]

const recentLimits = (run, now) => (run.st?.limits || []).filter((t) => now - t < LIMIT_WINDOW_MS).length
const lastModelMs = (run) => (run.st?.times || []).filter((t) => t.kind === 'model').at(-1)?.ms || 0
const planOf = (run) => (run.st?.plan?.of > 0 ? run.st.plan : null)

/** The 12 step vitals for the harness's run at this cycle (`run` as the harness builds it, `step` the cycle number, `now` for the slow-down window). */
export function stepState(run, step, now = Date.now()) {
  const mine = run.history.slice(run.before)
  const same = sameRun(run.history)
  const decisions = (run.st?.times || []).filter((t) => t.kind === 'decision')
  const limits = run.budget?.limits || { calls: 80, steps: 40 }
  const plan = planOf(run)
  const last = run.last
  return [
    plan ? clip(plan.done / plan.of) : clip(mine.length / (mine.length + 3)), // progress
    clip(0.4 * failedRun(run.history)), // errStreak: failed tool results in a row
    clip((same - 1) / 3.5), // repeats: the same result again and again
    mine.length >= 2 && mine.at(-1).gist !== mine.at(-2).gist ? 1 : 0, // changed: the last result differs from the one before
    last?.ok ? 0.6 : 0, // delta: the last step produced something
    clip(lastModelMs(run) / 5000), // latency: the provider's last request
    clip(recentLimits(run, now) / 2), // limited: slow-downs in the last minute
    last && !last.ok ? 1 : 0, // toolErr
    clip(decisions.length / limits.calls), // callsUsed
    clip(step / limits.steps), // stepsUsed
    clip((same - 1) / 3), // idle: no new result for a while
    plan && plan.done === plan.of ? 1 : 0, // evidence: every part of the plan finished
  ].map(round)
}

/**
 * What goes in the note BESIDE the vitals: the raw facts and what is known. `mdk` says whether the decision model's last "done" estimate is known (a missing number is not zero);
 * `pk` whether a plan has run. None of these is fed to the network.
 */
export function noteExtras(run, now = Date.now()) {
  const plan = planOf(run)
  const md = run.modelDone
  return {
    pk: plan ? 1 : 0,
    pd: plan ? round(plan.done / plan.of) : 0,
    mdk: Number.isFinite(md) ? 1 : 0,
    md: Number.isFinite(md) ? round(md) : 0,
    lim: recentLimits(run, now),
    lat: lastModelMs(run),
  }
}
