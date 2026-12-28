// The blind competitors. Each sees EXACTLY what the learned controller sees: the observation vector (names in protocol.js) and the legal list. None reads the hidden kind of an
// objective, a teacher's label, or the oracle group (a test feeds them scrambled oracle values and checks the orders do not change). They are one skeleton with settings,
// plus random: different strategies, one family of ideas, which BASELINES.md says plainly.
import { rng } from '../rng.js'
import { featuresOf, OP, SLOTS } from './protocol.js'

const IDX = Object.fromEntries(featuresOf('oracle').map((f, i) => [f.name, i]))
const order = (op, target = 0, agent = 0) => ({ op, target, agent })
const can = (legal, name, s = 0) =>
  legal.ops[OP[name]] && (name === 'wait' || name === 'recover' || name === 'compact' || legal.targets[OP[name]][s])

function slotOf(obs, s) {
  const g = (n) => obs[IDX[`${n}${s}`]]
  return {
    s,
    present: g('present') > 0,
    value: g('value'),
    slack: g('slack'),
    progress: g('progress'),
    scale: g('scale'),
    status: g('status'),
    repeat: g('repeat'),
    confirmed: g('confirmed'),
    c: Math.round(g('cheapFail') * 3),
    ct: Math.round(g('cheapTried') * 3),
    sf: Math.round(g('strongFail') * 3),
    st: Math.round(g('strongTried') * 3),
    af: Math.round(g('agentFail') * 3),
    at: Math.round(g('agentTried') * 3),
    clsCheap: g('clsCheap'),
    clsStrong: g('clsStrong'),
    skill: g('skill') > 0,
  }
}

/** Objectives that can be worked now, most pressing first. */
function workable(obs, haveValue) {
  return Array.from({ length: SLOTS }, (_, s) => slotOf(obs, s))
    .filter((x) => x.present && x.status !== -1 && x.status !== 0.33)
    .sort((a, b) => (haveValue ? b.value : 1) * (1.2 - b.slack) - (haveValue ? a.value : 1) * (1.2 - a.slack))
}

export function makeRandom(seed) {
  const r = rng(seed)
  return (_obs, legal) => {
    const ops = legal.ops.flatMap((v, i) => (v ? [i] : []))
    const op = ops[r.int(ops.length)]
    const ts = legal.targets[op].flatMap((v, i) => (v ? [i] : []))
    const as = legal.agents.flatMap((v, i) => (v ? [i] : []))
    return order(op, ts.length ? ts[r.int(ts.length)] : 0, as.length ? as[r.int(as.length)] : 0)
  }
}

/** The settings of the skeleton: what a hand-written operator would decide. */
export const DEFAULTS = {
  escalateAfter: 1, // cheap failures on an objective before the strong machines are tried
  stopAfter: 2, // strong failures before giving the objective up
  clsMin: 0.2, // go straight to a strong machine when the class estimate for the cheap ones is below this
  useFast: false, // try a fast model call before escalating
  verify: 'cheap', // 'always', 'never', or 'cheap' (only a result that came from the cheap machines)
  ctxLimit: 0.8, // compact the context above this
  agentFirst: 9, // hand to an agent when the descriptor `scale` is above this (9: never)
  ask: false, // ask the person about an objective that keeps failing
  skill: false, // learn a skill for a class whose cheap machines fail
  cache: false, // keep finished results; reuse them for repeated tasks
  routine: false, // start a routine for a class whose cheap machines work
  split: 9, // decompose objectives whose `scale` is above this (9: never)
  recover: true,
}

function finishing(o, x, legal) {
  if (x.status === 1) return can(legal, 'finish', x.s) ? order(OP.finish, x.s) : null
  const fromCheap = x.ct > 0 && x.st === 0 && x.at === 0
  const check = o.verify === 'always' || (o.verify === 'cheap' && fromCheap)
  if (check && can(legal, 'verify', x.s)) return order(OP.verify, x.s)
  if (o.cache && can(legal, 'cache_store', x.s)) return order(OP.cache_store, x.s)
  return can(legal, 'finish', x.s) ? order(OP.finish, x.s) : null
}

function escalate(o, x, legal) {
  if (x.scale > o.agentFirst && can(legal, 'agent', x.s))
    return order(OP.agent, x.s, Math.max(0, legal.agents.findIndex(Boolean)))
  if (can(legal, 'strong', x.s)) return order(OP.strong, x.s)
  if (can(legal, 'agent', x.s)) return order(OP.agent, x.s, Math.max(0, legal.agents.findIndex(Boolean)))
  if (can(legal, 'fast', x.s)) return order(OP.fast, x.s)
  return null
}

/** The objective keeps failing on the strong machines: ask the person if allowed, else give it up. */
function giveUp(o, x, legal) {
  if (o.ask && !x.confirmed && can(legal, 'ask_person', x.s)) return order(OP.ask_person, x.s)
  return can(legal, 'stop', x.s) ? order(OP.stop, x.s) : null
}

function working(o, x, legal) {
  if (o.cache && x.repeat === 1 && can(legal, 'cache_reuse', x.s)) return order(OP.cache_reuse, x.s)
  if (x.scale > o.split && can(legal, 'decompose', x.s)) return order(OP.decompose, x.s)
  if (x.sf >= o.stopAfter) return giveUp(o, x, legal)
  if (o.skill && x.c >= 1 && !x.skill && can(legal, 'learn_skill', x.s)) return order(OP.learn_skill, x.s)
  if (x.c >= o.escalateAfter || x.clsCheap < o.clsMin) return escalate(o, x, legal)
  if (o.useFast && x.c >= 1 && can(legal, 'fast', x.s)) return order(OP.fast, x.s)
  if (can(legal, 'tool', x.s)) return order(OP.tool, x.s)
  return escalate(o, x, legal) ?? (can(legal, 'fast', x.s) ? order(OP.fast, x.s) : null)
}

/** @returns {(obs: Float64Array, legal: any, first?: boolean) => any} */
export function makeHeuristic(opts = {}) {
  const o = { ...DEFAULTS, ...opts }
  return (obs, legal) => {
    if (o.recover && can(legal, 'recover') && obs[IDX.upTool] + obs[IDX.upFast] + obs[IDX.upStrong] < 3)
      return order(OP.recover)
    if (can(legal, 'compact') && obs[IDX.ctxFill] > o.ctxLimit) return order(OP.compact)
    for (const x of workable(obs, obs[IDX.haveValue] > 0)) {
      const pick = next(o, x, legal)
      if (pick) return pick
    }
    return order(OP.wait)
  }
}

/** What to do about one objective, or null when there is nothing worth doing for it now. */
function next(o, x, legal) {
  if (o.routine && x.clsCheap > 0.75 && x.ct >= 1 && can(legal, 'routine', x.s)) return order(OP.routine, x.s)
  return x.progress >= 0.999 || x.status >= 0.66 ? finishing(o, x, legal) : working(o, x, legal)
}

/** The named competitors. `tuned` is the setting found by the equal-effort search (tune.mjs). */
export const COMPETITORS = (tuned = {}) => [
  { id: 'random', family: 'random', what: 'a uniformly random legal order', make: (seed) => makeRandom(seed) },
  {
    id: 'greedy',
    family: 'skeleton',
    what: 'cheap machines first, escalate after one failure, never verify, never ask or invest',
    make: () => makeHeuristic({ verify: 'never' }),
  },
  {
    id: 'conservative',
    family: 'skeleton',
    what: 'the free tool and fast models only, always verify, give up quickly',
    make: () => makeHeuristic({ escalateAfter: 99, stopAfter: 1, verify: 'always', useFast: true }),
  },
  {
    id: 'aggressive',
    family: 'skeleton',
    what: 'strong machines at once, never verify',
    make: () => makeHeuristic({ clsMin: 2, verify: 'never' }),
  },
  {
    id: 'efficient',
    family: 'skeleton',
    what: 'tool, then fast, then strong; verify what came from cheap machines; compact early; keep results',
    make: () => makeHeuristic({ useFast: true, ctxLimit: 0.6, cache: true }),
  },
  {
    id: 'delegator',
    family: 'skeleton',
    what: 'hands everything that fails once to an agent',
    make: () => makeHeuristic({ agentFirst: -1 }),
  },
  {
    id: 'tuned',
    family: 'skeleton',
    what: 'the skeleton with its settings searched for as much effort as a learned run',
    make: () => makeHeuristic(tuned),
  },
]
