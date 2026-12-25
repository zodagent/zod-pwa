// What the harness knows, as the numbers a policy reads. The ONE network was trained on simulated vitals (micro/world.js); the real harness has no such vitals, so each is
// MAPPED from what the harness does record. The mapping is approximate and is the weakest link of the shadow: the raw vector is kept in every note, so a better mapping can be
// replayed over old notes. Every value is clipped to 0..1 and rounded, so what is recorded is exactly what the network was given.
const clip = (x) => Math.max(0, Math.min(1, x))
const round = (x) => Math.round(x * 1000) / 1000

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

/** Which mapping produced a state. A better mapping is a new number, so notes made with different mappings are never mixed. */
export const MAPPING_VERSION = 1

/**
 * Where each step vital comes from in the real harness (the simulator's meaning is in micro/world.js). direct: the harness records exactly this. derived: computed from what it
 * records, same meaning. proxy: a stand-in with a different meaning. absent: the harness has nothing, the slot is always 0.
 */
export const STEP_SOURCES = {
  progress: ['proxy', 'steps taken so far, saturating; the simulator knows how far along the objective is'],
  errStreak: ['derived', 'failed tool results in a row, from the history'],
  repeats: ['derived', 'the same result again and again, from the history'],
  changed: ['derived', 'the last result differs from the one before, from the history'],
  delta: ['proxy', 'the last step worked, as 0.6; the simulator measures progress made'],
  latency: [
    'proxy',
    "how long the last DECISION took; provider request times exist (st.times, kind 'model') but this mapping does not use them",
  ],
  limited: [
    'absent',
    "the requester sees the provider's 429 and 503 and waits them out, but records nothing the harness reads: a source exists, the plumbing does not",
  ],
  toolErr: ['direct', 'the last tool result failed'],
  callsUsed: ['derived', 'decisions made so far over the run budget'],
  stepsUsed: ['direct', 'cycle number over the step limit'],
  idle: ['proxy', 'the same as repeats here; the simulator counts steps since progress'],
  evidence: [
    'absent',
    "nothing in the harness says the objective is met; the decision model judges it, and even a plan's unmet checks are judged by it",
  ],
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

/** The 12 step vitals for the harness's run at this cycle (`run` as the harness builds it, `step` the cycle number). */
export function stepState(run, step) {
  const mine = run.history.slice(run.before)
  const same = sameRun(run.history)
  const decisions = (run.st?.times || []).filter((t) => t.kind === 'decision')
  const limits = run.budget?.limits || { calls: 80, steps: 40 }
  const last = run.last
  return [
    clip(mine.length / (mine.length + 3)), // progress: no real measure of the objective, so steps taken so far, saturating
    clip(0.4 * failedRun(run.history)), // errStreak: failed tool results in a row
    clip((same - 1) / 3.5), // repeats: the same result again and again
    mine.length >= 2 && mine.at(-1).gist !== mine.at(-2).gist ? 1 : 0, // changed: the last result differs from the one before
    last?.ok ? 0.6 : 0, // delta: the last step produced something
    clip((decisions.at(-1)?.ms || 0) / 5000), // latency: how long the last decision took
    0, // limited: the requester sees it, but records nothing the harness reads
    last && !last.ok ? 1 : 0, // toolErr
    clip(decisions.length / limits.calls), // callsUsed
    clip(step / limits.steps), // stepsUsed
    clip((same - 1) / 3), // idle: no new result for a while
    0, // evidence: nothing in the harness says "the objective is met"
  ].map(round)
}
