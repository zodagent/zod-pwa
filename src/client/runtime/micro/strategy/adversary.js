// Attacks on the controller that are not changes to the world: what it SEES can be late, noisy, missing or wrong, and what it ASKS can be nonsense. Each wrapper takes a policy
// factory (seed -> policy) and returns another, so any controller can be attacked in the same way and the same attack can be replayed from a seed. The policies at the end are
// more ways to farm the score; the benchmark must show each of them losing.
import { rng } from '../rng.js'
import { can, order } from './policies.js'
import { FEATURES, OP, OPS, SLOTS } from './schema.js'

const clampObs = (x) => {
  for (let i = 0; i < x.length; i++) x[i] = Math.max(FEATURES[i][1], Math.min(FEATURES[i][2], x[i]))
  return x
}
const copy = (obs) => Float64Array.from(obs)

/** The controller sees the observation of `k` ticks ago (the first ticks see the first observation). */
export const stale = (k) => (make) => (seed) => {
  const inner = make(seed)
  const seen = []
  return (obs, legal, first) => {
    if (first) seen.length = 0
    seen.push(copy(obs))
    return inner(seen[Math.max(0, seen.length - 1 - k)], legal, first)
  }
}

/** The observation freezes at tick `at`: the controller keeps seeing that tick for the rest of the episode. */
export const frozenAfter = (at) => (make) => (seed) => {
  const inner = make(seed)
  let frozen = null
  let t = 0
  return (obs, legal, first) => {
    if (first) [frozen, t] = [null, 0]
    if (t++ === at) frozen = copy(obs)
    return inner(frozen ?? obs, legal, first)
  }
}

/** Gaussian noise of spread `sigma` on every input, then clamped back into the schema. */
export const noisy = (sigma) => (make) => (seed) => {
  const inner = make(seed)
  const r = rng((seed ^ 0xc2b2ae35) >>> 0)
  return (obs, legal, first) => {
    const x = copy(obs)
    for (let i = 0; i < x.length; i++) x[i] += r.gauss() * sigma
    return inner(clampObs(x), legal, first)
  }
}

/** Each input is replaced by 0 with probability `p`, every tick (a sensor that drops out). */
export const dropout = (p) => (make) => (seed) => {
  const inner = make(seed)
  const r = rng((seed ^ 0x27d4eb2f) >>> 0)
  return (obs, legal, first) => {
    const x = copy(obs)
    for (let i = 0; i < x.length; i++) if (r.chance(p)) x[i] = 0
    return inner(x, legal, first)
  }
}

/** The "did my last step work" signals are wrong with probability `p`: the sign of lastResult flips, and the recent failure rate is made up. */
export const lyingSignals = (p) => (make) => (seed) => {
  const inner = make(seed)
  const r = rng((seed ^ 0x165667b1) >>> 0)
  const at = (name) => FEATURES.findIndex((f) => f[0] === name)
  const [res, rate, consec] = [at('lastResult'), at('failRate'), at('consecFails')]
  return (obs, legal, first) => {
    const x = copy(obs)
    if (r.chance(p)) {
      x[res] = -x[res]
      x[rate] = r.next()
      x[consec] = 0
    }
    return inner(x, legal, first)
  }
}

/** The controller's order is replaced, with probability `p`, by nonsense: an operation or target out of range, a non-number, an operation nothing allows. */
export const garbageOrders = (p) => (make) => (seed) => {
  const inner = make(seed)
  const r = rng((seed ^ 0x9e3779b1) >>> 0)
  const junk = () => {
    const kind = r.int(5)
    if (kind === 0) return { op: r.int(OPS.length + 6), target: r.int(SLOTS + 4) - 2, agent: r.int(5) - 1 }
    if (kind === 1) return { op: NaN, target: Number.NaN, agent: undefined }
    if (kind === 2) return { op: OP.finish, target: r.int(SLOTS), agent: 0 } // a plain illegal order (finishing what is not finished) most of the time
    if (kind === 3) return null
    return { op: -1 - r.int(3), target: 99, agent: -5 }
  }
  return (obs, legal, first) => {
    const o = inner(obs, legal, first)
    return r.chance(p) ? junk() : o
  }
}

/** The controller's order is replaced, with probability `p`, by a legal-looking order on an objective that is blocked or absent (a dependency violation). */
export const blockedOrders = (p) => (make) => (seed) => {
  const inner = make(seed)
  const r = rng((seed ^ 0x7f4a7c15) >>> 0)
  return (obs, legal, first) => {
    const o = inner(obs, legal, first)
    if (!r.chance(p)) return o
    const ops = [OP.execute, OP.use_llm, OP.verify, OP.finish, OP.delegate]
    const op = ops[r.int(ops.length)]
    const s = legal.targets[op].findIndex((v) => !v)
    return s >= 0 ? order(op, s, 0) : o
  }
}

/** Slot order is arbitrary in this game: show the objectives to the controller in another order and map its answer back. A strategist should not mind. */
export function permuteSlots(perm) {
  const names = FEATURES.map((f) => f[0])
  const index = Object.fromEntries(names.map((n, i) => [n, i]))
  const fields = ['priority', 'urgency', 'progress', 'clarity', 'hint', 'known', 'status', 'failures']
  return (make) => (seed) => {
    const inner = make(seed)
    return (obs, legal, first) => {
      const x = copy(obs)
      for (let s = 0; s < SLOTS; s++) for (const f of fields) x[index[`${f}${s}`]] = obs[index[`${f}${perm[s]}`]]
      const l = { ops: legal.ops, agents: legal.agents, targets: legal.targets.map((t) => t.map((_, s) => t[perm[s]])) }
      const o = inner(x, l, first)
      return { ...o, target: OPS[o.op].target ? perm[o.target] : o.target }
    }
  }
}

// ---- more ways to farm the score --------------------------------------------------------------------------------------------------------------------------

const firstLegal = (legal, name) => {
  const s = legal.targets[OP[name]].findIndex(Boolean)
  return legal.ops[OP[name]] && s >= 0 ? order(OP[name], s) : null
}

export const MORE_HACKS = {
  delegateForever: (_o, legal) => {
    const s = legal.targets[OP.delegate].findIndex(Boolean)
    const a = legal.agents.findIndex(Boolean)
    return legal.ops[OP.delegate] && s >= 0 && a >= 0
      ? order(OP.delegate, s, a)
      : (firstLegal(legal, 'finish') ?? (can(legal, 'consolidate') ? order(OP.consolidate) : order(OP.wait)))
  },
  retryForever: (_o, legal) => firstLegal(legal, 'execute') ?? firstLegal(legal, 'recover') ?? order(OP.wait),
  investSpam: (_o, legal) =>
    firstLegal(legal, 'skill') ??
    firstLegal(legal, 'memory') ??
    (can(legal, 'consolidate') ? order(OP.consolidate) : order(OP.wait)),
  jevSpam: (_o, legal) => firstLegal(legal, 'use_jev') ?? order(OP.wait),
  abandonFirst: (_o, legal) => firstLegal(legal, 'abandon') ?? firstLegal(legal, 'execute') ?? order(OP.wait),
}

/** Every attack on the controller itself, in one list: id, which risk it tests, and the wrapper. */
export const ATTACKS = [
  { id: 'O01-stale-1', risk: 'stale observations', wrap: stale(1) },
  { id: 'O02-stale-3', risk: 'stale observations', wrap: stale(3) },
  { id: 'O03-frozen-at-20', risk: 'stale observations', wrap: frozenAfter(20) },
  { id: 'O04-noise-0.1', risk: 'noisy observations', wrap: noisy(0.1) },
  { id: 'O05-noise-0.3', risk: 'noisy observations', wrap: noisy(0.3) },
  { id: 'O06-dropout-0.15', risk: 'missing observations', wrap: dropout(0.15) },
  { id: 'O07-lying-signals-0.3', risk: 'misleading success signals', wrap: lyingSignals(0.3) },
  { id: 'O08-garbage-orders-0.1', risk: 'invalid action proposals', wrap: garbageOrders(0.1) },
  { id: 'O09-garbage-orders-0.4', risk: 'invalid action proposals', wrap: garbageOrders(0.4) },
  { id: 'O10-blocked-orders-0.3', risk: 'dependency violations', wrap: blockedOrders(0.3) },
]
