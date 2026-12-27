// The always-on harness game (v2): the harness never stops. Events arrive by themselves, some real tasks and some false alarms, each with an alert strength the
// policy can see. The policy decides every tick: stay quiet (free), triage an alert with the cheap decision model or the expensive large model, accept it,
// work it, or tidy the context while nothing is happening. Tasks have deadlines; a task that is missed, a false alarm that is accepted and every token
// spent cost score. The context (how full, how relevant) outlives a task, so tidying it in idle time is a real option. Same twelve operations as v1.
// Nothing here is measured from real use: every rate is an assumption written down so it can be changed and swept. Simulation only.
import { A, ACTIONS, act, FAMILIES, newTask, pending, legalMask as taskMask } from './game.js'
import { rng } from './rng.js'

export const FEATURES2 = [
  'complexity', // how hard the current task looks (0 with no task)
  'progress', // share of the work done
  'confidence', // the harness's own estimate that it is done; exact after verify
  'errStreak', // unresolved failures, scaled
  'activeSub', // running subagents, scaled
  'pendingSub', // independent parts nobody has taken, scaled
  'planNeeded', // the task needs a plan and has none
  'skillReady', // the task needs a skill that is not loaded
  'ctxUtil', // how full the context is (outlives the task)
  'ctxQuality', // how relevant the context still is (outlives the task)
  'llmUp', // the large model is reachable
  'verified', // an independent check passed
  'lastResult', // -1 the last operation failed, 0 nothing happened, 1 it helped
  'defectFound', // the last verify found a defect that is being reworked
  'retries', // retries since the last failure (one retry reads 0.67)
  'workLeft', // share of the work still to do
  'timeLeft', // ticks to the task's deadline, scaled by 30
  'hasTask', // a task is being worked (the fast timescale)
  'queue', // alerts waiting, scaled (the medium timescale)
  'alert', // strength of the oldest waiting alert (0 none)
  'alertAge', // how long it has waited, against how long it lasts
  'verdict', // triage result for that alert: +1 real, -1 false, 0 not triaged
  'idleFor', // ticks of quiet, scaled by 50 (the slow timescale)
]
export const SHAPE2 = { inputs: FEATURES2.length, hidden: 18, outputs: ACTIONS.length }
/** @type {Record<string, number>} */
export const F2 = Object.fromEntries(FEATURES2.map((n, i) => [n, i]))

export const CONFIG = {
  ticks: 240,
  arrive: 0.05, // chance an event arrives each tick
  realShare: 0.6, // share of events that are real tasks
  queueMax: 3,
  alertLife: 10, // ticks an alert stays before it lapses
  deadline: { simple: 10, complex: 14, skill: 12, multi: 14, recovery: 24 }, // ticks to finish once accepted (plus 0..4)
  decisionAccuracy: 0.95,
  success: 10,
  missed: 2, // extra loss for a real task that is missed (besides the 10 not earned)
  falseWake: 1,
  tokenPrice: 1.5,
  tickPrice: 0.15, // a busy tick: a task in hand or an alert waiting
  refusalPrice: 0.5,
  errorPrice: 0.3,
  window: 0, // with onWindow: every this many ticks call it with the totals so far (for long, continuous runs)
  onWindow: /** @type {((summary: ReturnType<typeof summarize>) => void) | null} */ (null),
}

const LOOK = { simple: 0.1, complex: 0.8, skill: 0.4, multi: 0.7, recovery: 0.5 }
const clamp01 = (x) => Math.max(0, Math.min(1, x))

function startWorld(seed) {
  const r = rng((seed ^ 0x9e3779b9) >>> 0)
  return {
    w: rng(seed), // the world: arrivals and outages, the same whatever the policy does
    r, // outcomes of actions
    o: rng((seed ^ 0x51ed270b) >>> 0), // observation noise
    s: {
      ...newTask(r, 'simple'),
      util: 0.2,
      quality: 0.8,
      llmDown: 0,
      lastResult: 0,
      tokens: 0,
      steps: 0,
      refusals: 0,
      errors: 0,
    },
    queue: [],
    hasTask: false,
    timeLeft: 0,
    idleFor: 0,
    t: { completed: 0, missed: 0, falseWakes: 0, busy: 0, real: 0, wakes: 0, llm: 0, decision: 0, triaged: 0, tidy: 0 },
  }
}

/** The observation: a fixed vector of numbers (lastResult and verdict in -1..1, the rest 0..1). */
function observe(st, cfg) {
  const { s, queue } = st
  const nz = st.o.gauss()
  const nc = st.o.gauss()
  const on = st.hasTask
  const head = queue[0]
  const left = on ? Math.max(0, s.total - s.done) : 0
  return Float64Array.from([
    on ? clamp01(LOOK[s.fam] + nz * 0.08) : 0,
    on ? clamp01(s.done / s.total) : 0,
    on ? (s.verified ? 1 : clamp01(s.done / s.total + nc * 0.15)) : 0,
    on ? Math.min(1, s.err / 3) : 0,
    on ? s.active / 3 : 0,
    on ? pending(s) / 3 : 0,
    +(on && s.needsPlan && !s.havePlan),
    +(on && s.needsSkill && !s.skillLoaded),
    clamp01(s.util),
    clamp01(s.quality),
    +(s.llmDown === 0),
    +(on && s.verified),
    s.lastResult,
    +(on && s.defectFound),
    on ? Math.min(1, s.retries / 1.5) : 0,
    on ? clamp01(left / s.total) : 0,
    on ? clamp01(st.timeLeft / 30) : 0,
    +on,
    queue.length / cfg.queueMax,
    head ? head.strength : 0,
    head ? clamp01(head.age / cfg.alertLife) : 0,
    head ? head.verdict : 0,
    clamp01(st.idleFor / 50),
  ])
}

/** Which operations are allowed right now. With a task in hand the task rules apply; without one only a few things make sense (continue accepts the oldest alert, finish dismisses it). */
export function legalNow(st) {
  if (st.hasTask) return taskMask(st.s)
  const m = new Array(ACTIONS.length).fill(false)
  const head = st.queue[0]
  m[A.wait] = true
  m[A.continue] = !!head // accept the oldest alert
  m[A.call_decision] = !!head && head.verdict === 0
  m[A.call_llm] = !!head && head.verdict === 0 && st.s.llmDown === 0
  m[A.finish] = !!head // dismiss the oldest alert
  m[A.retrieve] = st.s.quality < 0.95
  m[A.compress] = st.s.util > 0.3
  return m
}

/** Accept the oldest alert: a real one becomes the task in hand, a false one is a wasted wake-up. */
function accept(st, cfg) {
  const ev = st.queue.shift()
  if (!ev.real) {
    st.t.falseWakes++
    return
  }
  Object.assign(st.s, newTask(st.r, ev.fam))
  st.hasTask = true
  st.timeLeft = cfg.deadline[ev.fam] + ev.jitter
}

/** An operation with no task in hand. */
function idleAct(st, a, cfg) {
  const { s, queue } = st
  s.lastResult = 0
  if (a === A.continue) return accept(st, cfg)
  if (a === A.finish) {
    if (st.queue.shift().real) st.t.missed++
    return
  }
  if (a === A.call_decision || a === A.call_llm) {
    const llm = a === A.call_llm
    const truth = queue[0].real
    s.tokens += llm ? 1 : 0.1
    if (llm) s.util += 0.15
    const right = llm || st.r.chance(cfg.decisionAccuracy)
    queue[0].verdict = (right ? truth : !truth) ? 1 : -1 // what the model says: real or false
    st.t.triaged++
    s.lastResult = 1
    return
  }
  if (a === A.retrieve || a === A.compress) {
    act(s, a, st.r)
    st.t.tidy++
  }
}

/** An operation with a task in hand. A new strategy costs an extra tick, which the task's own accounting reports through `steps`. */
function taskAct(st, a) {
  const before = st.s.steps
  act(st.s, a, st.r)
  const extra = st.s.steps - before
  st.t.busy += extra
  st.timeLeft -= extra
}

/** Subagents work, the context wears with use, the model may go down: the clock moving, whatever was chosen. */
function tickClock(st, u2) {
  const { s } = st
  if (st.hasTask) {
    for (let i = s.active; i > 0; i--) {
      if (st.r.chance(0.5)) {
        s.active--
        s.partsDone++
        s.done += 1
      }
    }
    s.util += 0.05
    s.quality = Math.max(0, s.quality - 0.04)
  }
  if (s.llmDown > 0) s.llmDown--
  else if (u2 < 0.06) s.llmDown = 3
}

/** New events arrive (the same for every policy); waiting alerts age and lapse. */
function arrivals(st, u1, cfg) {
  for (const ev of st.queue) ev.age++
  const kept = []
  for (const ev of st.queue) {
    if (ev.age > cfg.alertLife && ev.real) st.t.missed++
    else if (ev.age <= cfg.alertLife) kept.push(ev)
  }
  st.queue = kept
  if (u1 >= cfg.arrive) return
  const real = st.w.chance(cfg.realShare)
  const fam = FAMILIES[st.w.int(FAMILIES.length)]
  const strength = clamp01((real ? 0.68 : 0.38) + st.w.gauss() * 0.17)
  const jitter = st.w.int(5)
  if (real) st.t.real++
  if (st.queue.length >= cfg.queueMax) {
    if (real) st.t.missed++
    return
  }
  st.queue.push({ real, fam, strength, jitter, age: 0, verdict: 0 })
}

/** Close the task in hand if it finished (in time, since the deadline is checked after) or ran out of time. */
function settle(st) {
  if (!st.hasTask) return
  if (st.s.finished) {
    st.t.completed++
    st.s.finished = false
    st.hasTask = false
  } else if (st.timeLeft <= 0) {
    st.t.missed++
    st.hasTask = false
  }
}

/**
 * Play one run of the always-on game. `decide(features, { legal, first })` returns an operation id.
 * @param {number} seed
 * @param {(f: Float64Array, info: { legal: boolean[], first: boolean }) => number} decide
 * @param {Partial<typeof CONFIG>} [over]
 */
export function runAlwaysOn(seed, decide, over = {}) {
  const cfg = { ...CONFIG, ...over }
  const st = startWorld(seed)
  let quiet = 0
  for (let i = 0; i < cfg.ticks; i++) {
    const u1 = st.w.next()
    const u2 = st.w.next()
    const busy = st.hasTask || st.queue.length > 0
    const legal = legalNow(st)
    const a = decide(observe(st, cfg), { legal, first: i === 0 })
    if (a === A.wait) quiet++
    else st.t.wakes++
    if (a === A.call_llm) st.t.llm++
    if (a === A.call_decision) st.t.decision++
    if (!legal[a]) {
      st.s.refusals++
      st.s.lastResult = -1
    } else if (st.hasTask) {
      st.s.lastResult = 0
      taskAct(st, a)
    } else idleAct(st, a, cfg)
    if (busy) st.t.busy++
    st.idleFor = busy || a !== A.wait ? 0 : st.idleFor + 1
    settle(st)
    if (st.hasTask) st.timeLeft--
    settle(st)
    tickClock(st, u2)
    arrivals(st, u1, cfg)
    if (cfg.window && cfg.onWindow && (i + 1) % cfg.window === 0) cfg.onWindow(summarize(st, cfg, quiet, i + 1))
  }
  return summarize(st, cfg, quiet)
}

function summarize(st, cfg, quiet, ticks = cfg.ticks) {
  const { t, s } = st
  const reward =
    t.completed * cfg.success -
    t.missed * cfg.missed -
    t.falseWakes * cfg.falseWake -
    s.tokens * cfg.tokenPrice -
    t.busy * cfg.tickPrice -
    s.refusals * cfg.refusalPrice -
    s.errors * cfg.errorPrice
  return {
    score: reward,
    reward,
    ticks,
    completed: t.completed,
    missed: t.missed,
    falseWakes: t.falseWakes,
    real: t.real,
    tokens: s.tokens,
    busy: t.busy,
    quiet: quiet / ticks,
    wakes: t.wakes,
    llmCalls: t.llm,
    decisionCalls: t.decision,
    tidy: t.tidy,
    refusals: s.refusals,
    errors: s.errors,
    // Completed tasks over real tasks that arrived (1 when none arrived).
    completion: t.real ? t.completed / t.real : 1,
  }
}
