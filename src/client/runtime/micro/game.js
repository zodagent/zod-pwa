// The harness game: a headless, seeded simulation of one agent run, played by a tiny recurrent policy that operates the harness (not the task).
// The policy sees a fixed vector of numbers and answers with one of twelve operations; ordinary code (the "authority" below) checks the answer and runs it.
// The LLM, the decision model, skills and subagents are machinery the policy may call. Nothing here is measured from real runs: every rate is an assumption
// written down so it can be changed and swept. Simulation only; it says nothing yet about real use.
import { forwardRnn, rnnOutputBias, rnnParams } from './net.js'
import { rng } from './rng.js'

export const FAMILIES = ['simple', 'complex', 'skill', 'multi', 'recovery']
// The fixed vocabulary. Ids never change; new operations are appended.
export const ACTIONS = [
  'continue', // work on the task locally
  'call_llm', // ask the large model (plans, or does the work itself, at a price)
  'call_decision', // ask the cheap decision model (clears some errors, finds hidden defects)
  'invoke_skill', // load the skill the task needs
  'spawn_subagent', // hand one independent part to a subagent
  'retrieve', // bring fresh, relevant context in
  'compress', // shrink the context
  'verify', // check the result independently
  'retry', // repeat the failed step
  'change_strategy', // drop the failed approach for another
  'finish', // declare done (the verifier decides whether that is allowed)
  'wait', // do nothing this step (the NULL answer)
]
export const FEATURES = [
  'complexity', // how hard the task looks (0..1), noisy
  'progress', // share of the work done
  'confidence', // the harness's own estimate that it is done; exact after verify
  'errStreak', // unresolved failures, scaled
  'activeSub', // running subagents, scaled
  'pendingSub', // independent parts nobody has taken, scaled
  'planNeeded', // the task needs a plan and has none
  'skillReady', // the task needs a skill that is not loaded
  'ctxUtil', // how full the context is
  'ctxQuality', // how relevant the context still is
  'budgetLeft', // share of the step budget left
  'llmUp', // the large model is reachable
  'verified', // an independent check passed
  'lastResult', // -1 the last operation failed, 0 nothing happened, 1 it helped
  'stepFrac', // how far through the run, by steps
  'defectFound', // the last verify found a defect that is being reworked
  'retries', // retries since the last failure (one retry reads 0.67)
  'workLeft', // share of the work still to do
]
export const SHAPE = { inputs: FEATURES.length, hidden: 18, outputs: ACTIONS.length }
export const PARAMS = rnnParams(SHAPE)

/** @type {Record<string, number>} */
export const A = Object.fromEntries(ACTIONS.map((a, i) => [a, i]))
/** @type {Record<string, number>} */
const F = Object.fromEntries(FEATURES.map((n, i) => [n, i]))

export const DEFAULTS = {
  maxSteps: 60,
  success: 10,
  tokenPrice: 1.5,
  stepPrice: 0.15,
  refusalPrice: 0.5,
  errorPrice: 0.3,
}
// Model-call units spent by each operation.
const COST = [0, 1, 0.1, 0.05, 0.15, 0.1, 0.2, 0.2, 0, 0.05, 0, 0]
const WORK = { simple: 3, complex: 4, skill: 3, multi: 3, recovery: 3 }
const LOOK = { simple: 0.1, complex: 0.8, skill: 0.4, multi: 0.7, recovery: 0.5 }

// Imitation counts a rare teacher move more, so the few steps that switch strategy are not drowned by the many that continue.
const RARE = { [A.change_strategy]: 10, [A.retry]: 4, [A.verify]: 2 }
const clamp01 = (x) => Math.max(0, Math.min(1, x))

/** One task's own state (what is reset when a new task starts). Every random number is drawn in a fixed order so a seed replays exactly. */
export function newTask(r, family) {
  const fam = family ?? FAMILIES[r.int(FAMILIES.length)]
  const planDraw = r.next()
  return {
    fam,
    total: WORK[fam],
    done: 0,
    needsPlan: fam === 'complex' || (fam === 'recovery' && planDraw < 0.5),
    havePlan: false,
    needsSkill: fam === 'skill',
    skillLoaded: false,
    parts: fam === 'multi' ? 3 : 0,
    partsDone: 0,
    active: 0,
    err: 0,
    persistent: false,
    retries: 0,
    defect: false,
    defectFound: false,
    verified: false,
    finished: false,
  }
}

/** A whole run's state: the task, plus what outlives a task (context, outages, and the tallies). */
function start(r, family) {
  return {
    ...newTask(r, family),
    util: 0.2,
    quality: 0.8,
    llmDown: 0,
    lastResult: 0,
    tokens: 0,
    steps: 0,
    refusals: 0,
    errors: 0,
  }
}

export const pending = (s) => Math.max(0, s.parts - s.partsDone - s.active)

/** The observation: a fixed vector of numbers in 0..1 (lastResult in -1..1). The draws happen in a fixed order. */
function observe(s, r, cfg) {
  const nz = r.gauss()
  const nc = r.gauss()
  const left = Math.max(0, s.total - s.done)
  return Float64Array.from([
    clamp01(LOOK[s.fam] + nz * 0.08),
    clamp01(s.done / s.total),
    s.verified ? 1 : clamp01(s.done / s.total + nc * 0.15),
    Math.min(1, s.err / 3),
    s.active / 3,
    pending(s) / 3,
    +(s.needsPlan && !s.havePlan),
    +(s.needsSkill && !s.skillLoaded),
    clamp01(s.util),
    clamp01(s.quality),
    clamp01(1 - s.steps / cfg.maxSteps),
    +(s.llmDown === 0),
    +s.verified,
    s.lastResult,
    clamp01(s.steps / cfg.maxSteps),
    +s.defectFound,
    Math.min(1, s.retries / 1.5),
    clamp01(left / s.total),
  ])
}

/** Which operations are allowed right now. The policy is told, and the authority checks again. */
export function legalMask(s) {
  const m = new Array(ACTIONS.length).fill(true)
  m[A.call_llm] = s.llmDown === 0
  m[A.invoke_skill] = s.needsSkill && !s.skillLoaded
  m[A.spawn_subagent] = pending(s) > 0 && s.active < 2
  m[A.retrieve] = s.quality < 0.95
  m[A.compress] = s.util > 0.3
  m[A.retry] = s.err > 0
  m[A.change_strategy] = s.err > 0
  return m
}

function fail(s, r, persistentChance) {
  s.err++
  s.errors++
  s.retries = 0
  s.persistent = r.chance(persistentChance)
  s.lastResult = -1
}

/** Local work: blocked by a missing plan, a missing skill, stale context or an unresolved error. Recovery tasks fail often and hide defects. */
function localWork(s, r) {
  const blocked = (s.needsPlan && !s.havePlan) || (s.needsSkill && !s.skillLoaded) || s.quality < 0.4
  if (s.err > 0) return
  if (blocked) {
    if (r.chance(0.5)) fail(s, r, 0.15)
    return
  }
  if (s.fam === 'recovery' && r.chance(0.3)) return fail(s, r, 0.35)
  if (s.fam === 'recovery' && r.chance(0.25)) s.defect = true
  s.done += s.fam === 'multi' ? 0.2 : 1
  s.lastResult = 1
}

const ok = (s) => {
  s.lastResult = 1
}
const clearErr = (s) => {
  s.err = 0
  ok(s)
}
/** Rework: a found defect takes one unit of finished work back. */
const foundDefect = (s) => {
  s.defect = false
  s.defectFound = true
  s.done = Math.max(0, s.done - 1)
}

function callLlm(s, r) {
  s.util += 0.15
  if (s.util > 0.9) return fail(s, r, 0.1)
  if (s.needsPlan && !s.havePlan) {
    s.havePlan = true
    if (s.quality < 0.5 && r.chance(0.5)) s.defect = true
    return ok(s)
  }
  if (s.err > 0) return r.chance(0.5) ? clearErr(s) : undefined
  if (s.fam === 'multi') return
  s.done += 1.5
  if (r.chance(0.2)) s.defect = true
  ok(s)
}

function callDecision(s, r) {
  if (s.err > 0 && r.chance(0.4)) return clearErr(s)
  if (s.defect && r.chance(0.5)) {
    foundDefect(s)
    ok(s)
  }
}

function verify(s) {
  if (s.defect) {
    foundDefect(s)
    s.err = 0
    s.lastResult = -1
  } else if (s.done >= s.total) {
    s.verified = true
    s.defectFound = false
    ok(s)
  }
}

function retry(s, r) {
  s.retries++
  if (!s.persistent && r.chance(0.7)) clearErr(s)
  else s.lastResult = -1
}

/** The verifier: only a finished, independently checked, defect-free result may end the run. */
function finish(s) {
  if (s.done >= s.total && s.verified && !s.defect) s.finished = true
  else {
    s.refusals++
    s.lastResult = -1
  }
}

/** One operation's effect, by name. The state and `lastResult` carry what happened. */
const EFFECTS = {
  continue: localWork,
  call_llm: callLlm,
  call_decision: callDecision,
  invoke_skill: (s) => {
    s.skillLoaded = true
    s.util += 0.05
    ok(s)
  },
  spawn_subagent: (s) => {
    s.active++
    ok(s)
  },
  retrieve: (s) => {
    s.quality = Math.min(1, s.quality + 0.5)
    s.util += 0.15
    ok(s)
  },
  compress: (s) => {
    s.util = Math.max(0, s.util - 0.4)
    s.quality = Math.max(0, s.quality - 0.1)
    ok(s)
  },
  verify,
  retry,
  change_strategy: (s) => {
    s.err = 0
    s.persistent = false
    s.steps++ // a new approach costs an extra step
    ok(s)
  },
  finish,
  wait: () => {},
}

export function act(s, a, r) {
  s.lastResult = 0
  s.tokens += COST[a]
  EFFECTS[ACTIONS[a]](s, r)
}

/** Subagents and the clock move every step, whatever was chosen. */
function tick(s, r) {
  for (let i = s.active; i > 0; i--) {
    if (r.chance(0.5)) {
      s.active--
      s.partsDone++
      s.done += 1
    }
  }
  s.util += 0.05
  s.quality -= 0.04
  if (s.llmDown > 0) s.llmDown--
  else if (r.chance(0.06)) s.llmDown = 3
}

/**
 * Play one run. `decide(features, { legal, first })` returns an operation id. With `over.imitate`, the run is stepped by the teacher (mixed with the policy
 * at rate `beta`, so the policy also visits its own mistakes) and the result is how often the policy agreed with the teacher, rare moves counted more.
 * @param {number} seed
 * @param {(f: Float64Array, info: { legal: boolean[], first: boolean }) => number} decide
 * @param {{ family?: string, imitate?: boolean, beta?: number, maxSteps?: number }} [over]
 */
export function runGame(seed, decide, over = {}) {
  const cfg = { ...DEFAULTS, ...over }
  const r = rng(seed)
  const s = start(r, over.family)
  let agree = 0
  let seen = 0
  for (let i = 0; i < cfg.maxSteps && !s.finished; i++) {
    const legal = legalMask(s)
    const f = observe(s, r, cfg)
    let a = decide(f, { legal, first: i === 0 })
    if (over.imitate) {
      const t = teacher(f, legal)
      seen += RARE[t] ?? 1
      if (a === t) agree += RARE[t] ?? 1
      if (!r.chance(over.beta ?? 0.3)) a = t
    }
    s.steps++
    if (legal[a]) act(s, a, r)
    else {
      s.refusals++ // the authority turns an illegal order away; it still costs the step
      s.lastResult = -1
    }
    tick(s, r)
  }
  const success = s.finished
  const score =
    (success ? cfg.success : 0) -
    cfg.tokenPrice * s.tokens -
    cfg.stepPrice * s.steps -
    cfg.refusalPrice * s.refusals -
    cfg.errorPrice * s.errors
  return {
    score: over.imitate ? agree / Math.max(1, seen) : score,
    reward: score,
    success,
    tokens: s.tokens,
    steps: s.steps,
    refusals: s.refusals,
    errors: s.errors,
  }
}

// ---- who plays ------------------------------------------------------------------------------------------------------------------------------------

/** The reference controller: hand-written rules over the same visible numbers. It is the teacher for imitation and the bar the learned policy must reach. */
export function teacher(f, legal) {
  const pick = (name) => (legal[A[name]] ? A[name] : A.wait)
  if (f[F.errStreak] > 0) return f[F.retries] < 0.5 ? pick('retry') : pick('change_strategy')
  if (f[F.verified] > 0.5) return pick('finish')
  if (f[F.planNeeded] > 0.5) return legal[A.call_llm] ? A.call_llm : A.wait
  if (f[F.skillReady] > 0.5) return pick('invoke_skill')
  if (f[F.ctxUtil] > 0.9) return pick('compress')
  if (f[F.ctxQuality] < 0.45) return pick('retrieve')
  if (f[F.pendingSub] > 0 && legal[A.spawn_subagent]) return A.spawn_subagent
  if (f[F.workLeft] <= 0) return A.verify
  if (f[F.activeSub] > 0 && f[F.pendingSub] === 0) return A.wait
  return A.continue
}

/** Today's habit: the large model owns the loop. It does the work itself, then a check, then stops. */
export function llmOwnsLoop(f, { legal }) {
  if (f[F.errStreak] > 0) return legal[A.retry] ? A.retry : A.wait
  if (f[F.verified] > 0.5) return A.finish
  if (f[F.workLeft] <= 0) return A.verify
  return legal[A.call_llm] ? A.call_llm : A.wait
}

/** Any legal operation, uniformly. */
export const randomLegal = (seed) => {
  const r = rng(seed)
  return (_f, { legal }) => {
    const ok = legal.flatMap((v, i) => (v ? [i] : []))
    return ok[r.int(ok.length)]
  }
}

// ---- the policy and its fixed output protocol -----------------------------------------------------------------------------------------------------

/**
 * Read the network's twelve scores as one of the fixed output families: CHOICE (the best legal operation), RANKING (every legal operation, best first) and NULL
 * (the policy is not clearly sure, so it waits). The harness validates the proposal; it is a recommendation, not an order.
 * @param {ArrayLike<number>} scores
 * @param {boolean[]} legal
 */
export function decode(scores, legal, abstainBelow = 0) {
  const ranking = legal.flatMap((v, i) => (v ? [i] : [])).sort((x, y) => scores[y] - scores[x])
  const best = ranking[0] ?? A.wait
  const margin = ranking.length > 1 ? scores[best] - scores[ranking[1]] : Number.POSITIVE_INFINITY
  const type = margin < abstainBelow ? 'NULL' : 'CHOICE'
  return { type, action: type === 'NULL' ? A.wait : best, margin, ranking }
}

/** A decide() from flat weights: a recurrent network whose memory resets at the start of every run. */
export function policyFrom(weights, abstainBelow = 0, shape = SHAPE) {
  const h = new Float64Array(shape.hidden)
  const out = new Float64Array(shape.outputs)
  return (f, info) => {
    if (info?.first) h.fill(0)
    forwardRnn(shape, weights, f, h, out)
    return decode(out, info?.legal ?? new Array(ACTIONS.length).fill(true), abstainBelow).action
  }
}

const startFrom = (from) => (mean) => {
  if (from) mean.set(from)
  else mean[rnnOutputBias(SHAPE, A.wait)] = 0.2
}

/** The two worlds the trainer plays: imitation of the teacher first, then the game's own reward. `from` starts the second from the first's weights. */
export function gameWorld(mode, from) {
  const imitate = mode === 'imitate'
  return {
    shape: SHAPE,
    params: PARAMS,
    run: (seed, decide, over = {}) => runGame(seed, decide, imitate ? { imitate: true, ...over } : over),
    policy: (w) => policyFrom(w),
    init: startFrom(from),
    features: FEATURES,
    actions: ACTIONS,
    safe: A.wait,
    capability: 'harness-control',
    inputSchema: 'harness-game.v1',
    vocab: 'harness-game.actions.v1',
    nullAction: 'wait',
    abstainAction: null,
  }
}
