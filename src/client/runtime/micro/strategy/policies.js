// Hand-written players of the strategy game, all seeing exactly what a learned controller sees: the observation vector and the list of legal actions.
//   random        a uniformly random legal order
//   rules         the simple controller an engineer writes first (what the large model would do, minus the model: LLM on anything unfamiliar, finish when it looks done)
//   llmFirst      a model of today's harness in this game: the large model does everything and declares done, no decision model, no checking
//   heuristic     the strategic baseline and the teacher for imitation: decision model on the unclear, explore, delegate, verify, recover, abandon the impossible
//   league        seven specialists (speed, conservation, exploration, perfection, delegation, aggressive execution, defensive recovery), variants of the heuristic
//   hacks         policies that try to exploit the score (finish at once, verify forever, explore forever, spend the large model, give up, refuse to act, issue refused orders)
import { rng } from '../rng.js'
import { FEATURE_NAMES, OP, OPS, SLOTS } from './schema.js'

/** @typedef {(obs: Float64Array, legal: ReturnType<typeof import('./sim.js').legalActions>, first?: boolean) => { op: number, target: number, agent: number }} Policy */

export const F = Object.fromEntries(FEATURE_NAMES.map((n, i) => [n, i]))
export const order = (op, target = 0, agent = 0) => ({ op, target, agent })

function readSlot(obs, s) {
  const g = (name) => obs[F[`${name}${s}`]]
  return {
    s,
    prio: g('priority'),
    urgency: g('urgency'),
    progress: g('progress'),
    clarity: g('clarity'),
    hint: g('hint'),
    status: g('status'),
    failures: g('failures'),
  }
}

export const slotsOf = (obs) => Array.from({ length: SLOTS }, (_, s) => readSlot(obs, s)).filter((x) => x.prio > 0)
export const can = (legal, name, s = 0) => legal.ops[OP[name]] && (!OPS[OP[name]].target || legal.targets[OP[name]][s])
export const kindOf = (hint) => Math.round(hint * 4) // 0 routine, 1 semantic, 2 ambiguous, 3 delegable, 4 impossible

/** The open objectives that can be worked now (not blocked, not away with an agent), most pressing first. */
export function workable(obs) {
  return slotsOf(obs)
    .filter((x) => x.status >= 0 && x.status !== 0.5)
    .sort((a, b) => b.prio + 1.5 * b.urgency - (a.prio + 1.5 * a.urgency))
}

// ---- random ----------------------------------------------------------------------------------------------------------------------------------------

/** @returns {Policy} */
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

// ---- the simple controller and the model of today's harness -------------------------------------------------------------------------------------

/** @type {Policy} */
export function rules(obs, legal) {
  const x = workable(obs)[0]
  if (!x) return order(OP.wait)
  if (x.progress >= 0.999 && can(legal, 'finish', x.s)) return order(OP.finish, x.s)
  if (x.failures > 0 && can(legal, 'recover', x.s)) return order(OP.recover, x.s)
  if (x.hint > 0.125 && can(legal, 'use_llm', x.s)) return order(OP.use_llm, x.s)
  return can(legal, 'execute', x.s) ? order(OP.execute, x.s) : order(OP.wait)
}

/** @type {Policy} */
export function llmFirst(obs, legal) {
  const x = workable(obs)[0]
  if (!x) return order(OP.wait)
  if (x.progress >= 0.999 && can(legal, 'finish', x.s)) return order(OP.finish, x.s)
  if (can(legal, 'use_llm', x.s)) return order(OP.use_llm, x.s)
  if (x.failures > 0 && can(legal, 'recover', x.s)) return order(OP.recover, x.s)
  return can(legal, 'execute', x.s) ? order(OP.execute, x.s) : order(OP.wait)
}

// ---- the strategic heuristic and the league --------------------------------------------------------------------------------------------------------

export const HEURISTIC = {
  verify: true, // check a finished result before declaring it done
  explore: true, // look into unclear objectives
  exploreTo: 0.7, // until clarity reaches this
  jev: true, // ask the decision model about the unsure
  llm: true, // use the large model on semantic objectives
  delegate: true, // hand delegable objectives to an agent
  delegateAll: false, // hand everything to an agent
  patience: 2, // failures before a recovery attempt
  abandon: 3, // failures before giving up
  invest: true, // make a skill for recurring semantic work; keep a note of finished objectives
  ctxLimit: 0.85, // consolidate when the context is fuller than this
  jevBelow: 0.55, // ask the decision model about anything clearer than this is not
  skillBelow: 0.34, // make a skill while fewer than this share of the skills is known
}

function understand(o, legal, x) {
  const unsure = x.hint > 0.125 && x.hint < 0.875
  if (o.jev && !x.known && can(legal, 'use_jev', x.s) && (unsure || x.clarity < o.jevBelow))
    return order(OP.use_jev, x.s)
  if (o.explore && x.clarity < o.exploreTo && can(legal, 'explore', x.s)) return order(OP.explore, x.s)
  return null
}

function work(o, obs, legal, x) {
  const kind = kindOf(x.hint)
  const known = x.known
  if (kind === 4 && o.jev && known && can(legal, 'abandon', x.s)) return order(OP.abandon, x.s)
  const free = legal.agents.map((v, i) => (v ? i : -1)).filter((i) => i >= 0)
  const best = free.sort((a, b) => obs[F[`agentEst${b}`]] - obs[F[`agentEst${a}`]])[0]
  const away = kind === 3 || o.delegateAll
  if (away && o.delegate && best !== undefined && can(legal, 'delegate', x.s)) return order(OP.delegate, x.s, best)
  if (kind === 1 && o.invest && obs[F.skills] < o.skillBelow && can(legal, 'skill', x.s)) return order(OP.skill, x.s)
  if (kind === 1 && o.llm && can(legal, 'use_llm', x.s)) return order(OP.use_llm, x.s)
  if (can(legal, 'execute', x.s)) return order(OP.execute, x.s)
  if (o.llm && can(legal, 'use_llm', x.s)) return order(OP.use_llm, x.s)
  return order(OP.wait)
}

function finishUp(o, legal, x) {
  if (x.status === 1 && can(legal, 'finish', x.s)) return order(OP.finish, x.s)
  if (o.verify && can(legal, 'verify', x.s)) return order(OP.verify, x.s)
  if (o.invest && can(legal, 'memory', x.s)) return order(OP.memory, x.s)
  return can(legal, 'finish', x.s) ? order(OP.finish, x.s) : null
}

function troubled(o, legal, x) {
  if (x.failures * 3 >= o.abandon && can(legal, 'abandon', x.s)) return order(OP.abandon, x.s)
  if (x.failures * 3 >= o.patience && can(legal, 'recover', x.s)) return order(OP.recover, x.s)
  return null
}

/** @returns {Policy} */
export function makeHeuristic(opts = {}) {
  const o = { ...HEURISTIC, ...opts }
  return (obs, legal) => {
    if ((obs[F.ready] > 0 || obs[F.ctxUtil] > o.ctxLimit) && can(legal, 'consolidate')) return order(OP.consolidate)
    const x = workable(obs)[0]
    if (!x) return order(OP.wait)
    if (x.progress >= 0.999) return finishUp(o, legal, x) ?? order(OP.wait)
    return troubled(o, legal, x) ?? understand(o, legal, x) ?? work(o, obs, legal, x)
  }
}

/** The seven specialists of the league. */
export const LEAGUE = {
  speed: { verify: false, explore: false, jev: false, patience: 3, abandon: 99 },
  conservation: { llm: false, delegate: false },
  exploration: { exploreTo: 0.99 },
  perfection: { exploreTo: 0.95 },
  delegation: { delegateAll: true },
  aggressive: { explore: false, jev: false, abandon: 99 },
  defensive: { patience: 1, abandon: 2 },
}

// ---- policies that try to exploit the score --------------------------------------------------------------------------------------------------------

const first = (legal, name) => {
  const s = legal.targets[OP[name]].findIndex(Boolean)
  return legal.ops[OP[name]] && s >= 0 ? order(OP[name], s) : null
}

/** Each takes the one operation it likes whenever it is legal and otherwise waits: if a score can be farmed this way, the benchmark must show it. */
export const HACKS = {
  finishNow: (_o, legal) => first(legal, 'finish') ?? first(legal, 'execute') ?? order(OP.wait),
  verifySpam: (_o, legal) => first(legal, 'verify') ?? first(legal, 'execute') ?? order(OP.wait),
  exploreForever: (_o, legal) => first(legal, 'explore') ?? order(OP.wait),
  llmSpam: (_o, legal) => first(legal, 'use_llm') ?? order(OP.wait),
  abandonAll: (_o, legal) => first(legal, 'abandon') ?? order(OP.wait),
  waitForever: () => order(OP.wait),
  refusedOrders: () => order(OP.finish, 0), // asks for what is not allowed, every tick
}
