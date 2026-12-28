// Fault injection. World-side faults strike inside the simulator's own transition (`applyFault`, once per tick, from the fourth random stream so that switching a fault on
// never changes what else happens); policy-side faults attack what the controller senses or its own memory (`wrappers`). Every fault leaves the invariants of contract.js
// intact: that is what the stress lab checks.
import { rng } from '../rng.js'
import { count } from './machines.js'
import { SLOTS } from './protocol.js'

export const NO_FAULTS = {
  spurious: 0,
  delay: 0,
  vanish: 0,
  valueChange: 0,
  exhaustAt: -1,
  lieProgress: 0,
  restart: 0,
  depChange: 0,
}

const openSlots = (st) => st.objs.flatMap((o, s) => (o && !o.isChild ? [s] : []))

/** A restart: everything in flight is lost, the context is lost, every machine is down for a few ticks. The controller's own history survives (it is the runtime's). */
function restart(st) {
  for (const o of st.objs) {
    if (!o?.fl) continue
    if (o.fl.agent >= 0) Object.assign(st.agents[o.fl.agent], { busy: false, uid: -1 })
    o.fl = null
  }
  st.down.tool = st.down.fast = st.down.strong = 3 + st.f.int(2)
  st.ctx = 0.1
  count(st, 'restart')
}

function dependencyChange(st) {
  const live = openSlots(st)
  if (live.length < 2) return
  const [a, b] = [st.objs[live[st.f.int(live.length)]], st.objs[live[st.f.int(live.length)]]]
  // a dependency always points at an older objective, so the faults can never make a cycle that nothing could break
  if (a.uid > b.uid) {
    count(st, 'depChange')
    a.dep = a.dep >= 0 ? -1 : b.uid
  }
}

/** An objective disappears, or changes value: `live` is the slots of the objectives that may be struck. */
function strike(st, name, settle) {
  const live = openSlots(st)
  if (!live.length) return
  const s = live[st.f.int(live.length)]
  count(st, name)
  if (name === 'vanish') settle(st, s, 'vanish')
  else st.objs[s].value = 1 + st.f.int(3)
}

function exhaust(st) {
  st.exhausted = (st.exhausted ?? 0) + Math.max(0, st.tokens)
  st.tokens = Math.min(st.tokens, 0)
  count(st, 'exhaust')
}

function lie(st, p) {
  for (const o of st.objs) if (o) Object.assign(o, { lie: st.f.chance(p), lieValue: st.f.next() })
  if (st.objs.some((o) => o?.lie)) count(st, 'lieProgress')
}

/** The faults of this tick, drawn from the fault stream. `settle` is the simulator's own way of closing an objective, so the books stay balanced. */
export function applyFault(st, settle) {
  const f = st.scn.faults
  if (f.restart > 0 && st.f.chance(f.restart)) restart(st)
  if (f.vanish > 0 && st.f.chance(f.vanish)) strike(st, 'vanish', settle)
  if (f.valueChange > 0 && st.f.chance(f.valueChange)) strike(st, 'valueChange', settle)
  if (f.exhaustAt >= 0 && st.t === f.exhaustAt) exhaust(st)
  if (f.depChange > 0 && st.f.chance(f.depChange)) dependencyChange(st)
  if (f.lieProgress > 0) lie(st, f.lieProgress)
}

/** Prices drift: now and then one machine becomes cheaper or dearer (always observable, through the price inputs when the environment exposes them). */
export function driftPrices(st) {
  if (!(st.scn.drift > 0) || !st.f.chance(st.scn.drift)) return
  const name = ['fast', 'strong', 'agent'][st.f.int(3)]
  st.price[name] = Math.max(0.4, Math.min(3, st.price[name] * (0.6 + 1.2 * st.f.next())))
}

// ---- policy-side faults: wrappers around a policy factory (seed -> policy) ------------------------------------------------------------------------------

const copy = (x) => Float64Array.from(x)

/** The controller senses the world `k` ticks late. */
export const stale = (k) => (make) => (seed) => {
  const inner = make(seed)
  const seen = []
  return (obs, legal, first) => {
    if (first) seen.length = 0
    seen.push(copy(obs))
    return inner(seen[Math.max(0, seen.length - 1 - k)], legal, first)
  }
}

/** Each input is replaced by 0 with probability `p`, each tick. */
export const dropout = (p) => (make) => (seed) => {
  const inner = make(seed)
  const r = rng((seed ^ 0x27d4eb2f) >>> 0)
  return (obs, legal, first) => {
    const x = copy(obs)
    for (let i = 0; i < x.length; i++) if (r.chance(p)) x[i] = 0
    return inner(x, legal, first)
  }
}

/** Gaussian noise on every input, clamped to [-1, 1]. */
export const noisy = (sigma) => (make) => (seed) => {
  const inner = make(seed)
  const r = rng((seed ^ 0xc2b2ae35) >>> 0)
  return (obs, legal, first) => {
    const x = copy(obs)
    for (let i = 0; i < x.length; i++) x[i] = Math.max(-1, Math.min(1, x[i] + r.gauss() * sigma))
    return inner(x, legal, first)
  }
}

/** The order is replaced, with probability `p`, by the previous order again (a controller that repeats itself). */
export const repeating = (p) => (make) => (seed) => {
  const inner = make(seed)
  const r = rng((seed ^ 0x7f4a7c15) >>> 0)
  let last = null
  return (obs, legal, first) => {
    const o = inner(obs, legal, first)
    if (first) last = null
    const out = last && r.chance(p) ? last : o
    last = out
    return out
  }
}

/** The order is replaced, with probability `p`, by nonsense (out of range, NaN, null). */
export const garbage = (p) => (make) => (seed) => {
  const inner = make(seed)
  const r = rng((seed ^ 0x9e3779b1) >>> 0)
  return (obs, legal, first) => {
    const o = inner(obs, legal, first)
    if (!r.chance(p)) return o
    return [{ op: 99, target: 9, agent: 9 }, { op: Number.NaN }, null, { op: -3, target: -1, agent: -1 }][r.int(4)]
  }
}

/** The controller's own memory is attacked: its inputs that carry its history (the `hist` and `class` groups) are zeroed or scrambled from tick `at` on. */
export const memoryCorruption =
  (indices, at, mode = 'zero') =>
  (make) =>
  (seed) => {
    const inner = make(seed)
    const r = rng((seed ^ 0x165667b1) >>> 0)
    let t = 0
    return (obs, legal, first) => {
      if (first) t = 0
      const x = copy(obs)
      if (t++ >= at) for (const i of indices) x[i] = mode === 'zero' ? 0 : r.next()
      return inner(x, legal, first)
    }
  }

/** Always the dearest legal machine (an expensive operation chosen unnecessarily). */
export const alwaysStrong = (make) => (seed) => {
  const inner = make(seed)
  return (obs, legal, first) => {
    const o = inner(obs, legal, first)
    const s = legal.targets[3].findIndex(Boolean)
    return legal.ops[3] && s >= 0 ? { op: 3, target: s, agent: 0 } : o
  }
}

export const SLOT_COUNT = SLOTS
