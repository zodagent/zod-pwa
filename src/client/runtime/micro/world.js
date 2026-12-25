// The harness world: a headless, seeded simulation of one run of the agent loop, with no screen and no model calls. Each step the harness is in a hidden
// situation and sees only noisy vitals (the same kind the heartbeat would publish). It chooses an action, or defers to the decision model, which costs a call.
// Nothing here is measured from real runs: every rate below is an assumption written down so it can be changed and swept.
import { rng } from './rng.js'

export const SITUATIONS = ['progressing', 'transient', 'hard', 'loop', 'human', 'done']
// The harness's possible moves. 'defer' asks the decision model; all others are done locally.
export const ACTIONS = ['continue', 'retry', 'wait', 'switch', 'escalate', 'finish', 'stop', 'defer']
export const FEATURES = [
  'progress', // how far along the objective looks (0..1), noisy
  'errStreak', // failures in a row, scaled
  'repeats', // identical results in a row, scaled
  'changed', // the last result differed from the one before
  'delta', // progress made by the last step
  'latency', // provider latency against normal, scaled
  'limited', // provider answered "slow down" (429)
  'toolErr', // the last tool call failed
  'callsUsed', // share of the model-call budget spent
  'stepsUsed', // share of the step budget spent
  'idle', // steps since progress, scaled
  'evidence', // the result carries proof that the objective is met
]
const BEST = {
  progressing: 'continue',
  transient: 'retry',
  hard: 'switch',
  loop: 'escalate',
  human: 'stop',
  done: 'finish',
}

/** Costs in model-call units: a decision-model call is 1; the big model, when the harness escalates, is `big`. */
export const DEFAULTS = { dmAccuracy: 0.92, noise: 0.18, big: 8, maxSteps: 60, value: 40, ambiguity: 0.25 }

const idx = (a) => ACTIONS.indexOf(a)

// How each hidden situation shows in the vitals (before noise). The three costly ones look alike some of the time (see `ambiguity`).
const LOOKS = {
  progressing: { err: 0, rep: 0, ch: 1, d: 0.6, lat: 0.2, lim: 0, te: 0, idle: 0.1 },
  transient: { err: 0.4, rep: 0.1, ch: 0, d: 0, lat: 0.6, lim: 0.5, te: 1, idle: 0.3 },
  hard: { err: 0.8, rep: 0.5, ch: 0, d: 0, lat: 0.3, lim: 0, te: 1, idle: 0.5 },
  loop: { err: 0.5, rep: 0.9, ch: 0, d: 0, lat: 0.3, lim: 0, te: 0.3, idle: 0.9 },
  human: { err: 0.4, rep: 0.6, ch: 0, d: 0, lat: 0.3, lim: 0, te: 0.5, idle: 0.7 },
  done: { err: 0, rep: 0, ch: 1, d: 0.3, lat: 0.2, lim: 0, te: 0, idle: 0.1 },
}
const ALIKE = { err: 0.6, rep: 0.7, ch: 0, d: 0, lat: 0.3, lim: 0, te: 0.6, idle: 0.7 }

/** What the harness sees this step: the situation's look, blurred by noise. The draws happen in a fixed order, so a seed replays exactly. */
function observe(r, sit, st, cfg) {
  const n = () => r.gauss() * cfg.noise
  const bit = (on, pOn, pOff) => (r.chance(on ? pOn : pOff) ? 1 : 0)
  const costly = sit === 'hard' || sit === 'loop' || sit === 'human'
  const look = costly && r.chance(cfg.ambiguity) ? ALIKE : LOOKS[sit]
  const f = Array(FEATURES.length).fill(0)
  f[0] = sit === 'done' ? 0.95 + n() * 0.3 : Math.min(0.8, st.got / st.need) + n() * 0.3
  f[1] = look.err + n()
  f[2] = look.rep + n()
  f[3] = bit(look.ch, 1 - cfg.noise * 0.5, cfg.noise * 0.5)
  f[4] = look.d + n()
  f[5] = look.lat + n()
  f[6] = bit(look.lim, 0.5 + cfg.noise, cfg.noise * 0.3)
  f[7] = bit(look.te, look.te, cfg.noise * 0.3)
  f[8] = st.calls / st.callCap
  f[9] = st.steps / cfg.maxSteps
  f[10] = look.idle + n()
  f[11] = bit(sit === 'done', 0.85, cfg.noise * 0.2)
  return f
}

/** The next hidden situation: mostly progress, with trouble that grows with how flaky this task is. */
function nextSit(r, sit, st, ep) {
  if (st.got >= st.need) return 'done'
  if (sit === 'progressing' || sit === 'done') {
    const x = r.next()
    if (x < ep.flaky) return 'transient'
    if (x < ep.flaky + ep.trouble * 0.45) return 'hard'
    if (x < ep.flaky + ep.trouble * 0.8) return 'loop'
    if (x < ep.flaky + ep.trouble) return 'human'
    return 'progressing'
  }
  return sit // trouble stays until the right move clears it
}

/** "finish" and "stop" end the run; they are right only in the situation they fit. */
function ends(act, sit, t) {
  if (act === 'finish') {
    if (sit === 'done') t.success = true
    else t.falseDone++
    return true
  }
  if (act === 'stop') {
    if (sit === 'human')
      t.success = true // handing a stuck run to the person is the right end for it
    else t.falseStop++
    return true
  }
  return false
}

/** What a move does to the world; returns the situation after it. */
function move(act, sit, r, st, t, ep) {
  if (act === 'escalate') {
    t.bigCalls++
    st.calls++
    // The big model clears a loop or a hard case, for a price; anywhere else it is a wasted step.
    if (sit === 'loop' || sit === 'hard') return 'progressing'
    t.wasted++
    return sit
  }
  const good = act === BEST[sit] || (sit === 'transient' && act === 'wait' && r.chance(0.6))
  if (sit === 'progressing' && act === 'continue') {
    st.got++
    return nextSit(r, sit, st, ep)
  }
  if (good && sit !== 'progressing' && sit !== 'done') return 'progressing'
  t.wasted++ // a move that fixes nothing, or carrying on after the work is finished
  return sit
}

/**
 * Run one episode with `decide(features, info) -> action index`. The decision model is reached only through the 'defer' action, so a policy cannot
 * see the hidden situation. Returns the totals of the run.
 * @param {number} seed
 * @param {(f: number[], info: { step: number, vetoes: number }) => number} decide
 * @param {Partial<typeof DEFAULTS> & { trace?: (f: number[], chosen: number, oracle: number) => void }} [over] `trace` sees each step with the oracle answer, for calibration only
 */
export function runEpisode(seed, decide, over = {}) {
  const cfg = { ...DEFAULTS, ...over }
  const r = rng(seed)
  const ep = { flaky: 0.04 + r.next() * 0.1, trouble: 0.02 + r.next() * 0.1 }
  const st = { got: 0, need: 6 + r.int(10), calls: 0, steps: 0, callCap: 80 }
  const t = {
    success: false,
    decisionCalls: 0,
    bigCalls: 0,
    wasted: 0,
    falseStop: 0,
    falseDone: 0,
    vetoes: 0,
    steps: 0,
    deferred: 0,
    cost: 0,
  }
  let sit = 'progressing'
  for (; st.steps < cfg.maxSteps; st.steps++) {
    if (st.got >= st.need) sit = 'done'
    const f = observe(r, sit, st, cfg)
    let a = decide(f, { step: st.steps, vetoes: t.vetoes })
    // The harness keeps the veto: "finish" without evidence and a high progress reading is never taken on a policy's word, it becomes a question.
    if (ACTIONS[a] === 'finish' && (f[11] < 0.5 || f[0] < 0.88)) {
      t.vetoes++
      a = idx('defer')
    }
    // The decision model is right with probability dmAccuracy, otherwise it picks some other move (see the 'defer' step below).
    cfg.trace?.(f, a, idx(BEST[sit])) // for calibration only: the oracle answer is recorded, never shown to the policy
    if (ACTIONS[a] === 'defer') {
      t.deferred++
      t.decisionCalls++
      st.calls++
      a = r.chance(cfg.dmAccuracy) ? idx(BEST[sit]) : r.int(ACTIONS.length - 1)
    }
    const act = ACTIONS[a]
    t.steps++
    if (ends(act, sit, t)) break
    sit = move(act, sit, r, st, t, ep)
    if (act !== 'escalate' && t.wasted > 25) break
  }
  t.cost = t.decisionCalls + t.bigCalls * cfg.big
  return { ...t, score: (t.success ? cfg.value : 0) - t.cost - t.wasted * 0.5 - t.falseStop * 10 - t.falseDone * 10 }
}
