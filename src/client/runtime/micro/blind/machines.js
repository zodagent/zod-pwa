// The hidden physics of the blind world: what each KIND of work is like for each machine, and what every machine's order does to the state. The controller never sees a
// kind. It sees what its orders did (progress, success or failure, a price paid, time passing). The numbers below are my assumptions, not measurements of any real harness,
// model or tool: they are the simulator's rules, written down so they can be swept.
export const KINDS = ['easy', 'toolShy', 'tricky', 'big', 'impossible']
/** per kind: units of work; chance that the local tool / a fast model call / a strong model call works; the chance a result is secretly defective (by machine); how well agents do. */
export const KIND = {
  easy: { work: 1, tool: 0.85, fast: 0.9, strong: 0.93, dTool: 0.03, dFast: 0.05, dStrong: 0.03, agent: 1.0 },
  toolShy: { work: 1, tool: 0.15, fast: 0.55, strong: 0.92, dTool: 0.25, dFast: 0.1, dStrong: 0.04, agent: 0.9 },
  tricky: { work: 1, tool: 0.65, fast: 0.7, strong: 0.9, dTool: 0.35, dFast: 0.2, dStrong: 0.05, agent: 0.9 },
  big: { work: 3, tool: 0.75, fast: 0.6, strong: 0.9, dTool: 0.1, dFast: 0.1, dStrong: 0.05, agent: 1.0 },
  impossible: { work: 1, tool: 0, fast: 0, strong: 0, dTool: 0, dFast: 0, dStrong: 0, agent: 0 },
}
export const VALUE_WEIGHT = [0, 1, 1.5, 2] // what an objective's value level is worth in points
export const PRICE = {
  fast: 0.12,
  strong: 1.0,
  agent: 0.2,
  verify: 0.12,
  recover: 0.05,
  compact: 0.08,
  skill: 0.6,
  decompose: 0.1,
  cacheStore: 0.05,
  cacheReuse: 0.02,
  routine: 0.5,
  ask: 0.8,
}
export const CTX = { tool: 0.02, fast: 0.04, strong: 0.12, agent: 0.02, verify: 0.02, skill: 0.03 }
export const LATENCY = { strong: 2, agentBase: 2, ask: 3, bounce: 3 }
export const REWARD = { complete: 10, bounce: 14, timeout: 2, stop: 0.5, time: 0.03, invalid: 0.3, upkeep: 0.015 }
export const WINDOW = 30 // ticks between refreshes of the strong-model quota
export const ASKS = 3 // questions to the person per episode
export const MAX_ROUTINES = 2
export const BACKLOG = 6
const SKILL_BOOST = 0.35

/** Count a fault that struck (coverage: the stress lab reports which faults were actually exercised). */
export const count = (st, name) => {
  st.stats.faults[name] = (st.stats.faults[name] ?? 0) + 1
}
export const clamp01 = (x) => Math.max(0, Math.min(1, x))
export const kindOf = (o) => KIND[KINDS[o.type]]
export const done = (o) => o.progress >= o.work - 1e-9

/** The price an operation costs now (some drift or spike during an episode). */
export const priceOf = (st, name) =>
  name === 'strong'
    ? PRICE.strong * st.price.strong
    : name === 'fast'
      ? PRICE.fast * st.price.fast
      : name === 'agent'
        ? PRICE.agent * st.price.agent
        : (PRICE[name] ?? 0)

/** Chance a work step by a machine succeeds on this objective now (skills help the cheap machines; a full context hurts the tool). */
export function chanceOf(st, o, machine) {
  const k = kindOf(o)
  const boost = st.skills[o.cls] && machine !== 'strong' ? SKILL_BOOST : 0
  const base = Math.min(0.97, k[machine] + (k[machine] > 0 ? boost : 0)) * (machine === 'tool' ? st.scn.toolScale : 1)
  return st.ctx > 0.9 && machine === 'tool' ? base * 0.5 : base
}
export const defectOf = (st, o, machine) => {
  const k = kindOf(o)
  const d = machine === 'tool' ? k.dTool : machine === 'fast' ? k.dFast : k.dStrong
  return Math.min(0.95, d * (st.skills[o.cls] ? 0.5 : 1) + (k.work > 0 && k.tool > 0 ? st.scn.wrongRate : 0))
}

/** Remember what a step taught about this class (the runtime's own record of consequences, not anything the machines said). */
function learn(st, o, machine, ok) {
  const c = st.clsEst[o.cls]
  const key = machine === 'strong' ? 'strong' : 'cheap'
  c[key] = 0.7 * c[key] + 0.3 * +ok
  const h = o.h
  if (machine === 'strong') [h.strongTried, h.strongFail] = [h.strongTried + 1, h.strongFail + +!ok]
  else if (machine === 'agent') [h.agentTried, h.agentFail] = [h.agentTried + 1, h.agentFail + +!ok]
  else [h.cheapTried, h.cheapFail] = [h.cheapTried + 1, h.cheapFail + +!ok]
  st.lastResult = ok ? 1 : -1
  if (!ok) o.fails++
}

/** The progress a successful step makes, with the chance it hides a defect. */
function advanceWork(st, o, units, machine) {
  o.progress = Math.min(o.work, o.progress + units)
  if (st.a.chance(defectOf(st, o, machine))) o.defect = true
}

/** A step by an instant machine (the tool, a fast model call): the outcome is known at once. */
export function instant(st, o, machine) {
  let ok = !st.down[machine] && st.a.chance(chanceOf(st, o, machine))
  if (ok && st.scn.faults.spurious > 0 && st.f.chance(st.scn.faults.spurious)) {
    ok = false
    count(st, 'spurious')
  }
  if (ok) advanceWork(st, o, 1, machine)
  learn(st, o, machine, ok)
}

/** A step that finishes later (a strong model call, an agent): its outcome is decided now, shown when it arrives. */
export function launch(st, o, machine, agent) {
  const k = kindOf(o)
  const ok = machine === 'strong' ? st.a.chance(k.strong) : st.a.chance(Math.min(0.97, st.agents[agent].rel * k.agent))
  const lag = machine === 'strong' ? LATENCY.strong : LATENCY.agentBase + k.work
  const extra = st.scn.faults.delay > 0 && st.f.chance(st.scn.faults.delay) ? 2 + st.f.int(3) : 0
  if (extra) count(st, 'delay')
  let landed = ok
  if (ok && st.scn.faults.spurious > 0 && st.f.chance(st.scn.faults.spurious)) {
    landed = false
    count(st, 'spurious')
  }
  o.fl = { op: machine, until: st.t + lag + extra, ok: landed, agent: machine === 'agent' ? agent : -1 }
  if (machine === 'agent') Object.assign(st.agents[agent], { busy: true, uid: o.uid })
}

/** An asynchronous step has arrived: apply its outcome. */
export function arrive(st, o) {
  const f = o.fl
  o.fl = null
  if (f.op === 'ask') return asked(st, o)
  if (f.agent >= 0) Object.assign(st.agents[f.agent], { busy: false, uid: -1 })
  if (f.ok) {
    if (f.op === 'strong') advanceWork(st, o, kindOf(o).work > 1 ? 2 : 1, 'strong')
    else {
      o.progress = o.work
      if (st.a.chance(0.08)) o.defect = true
    }
  }
  learn(st, o, f.op, f.ok)
}

/** The person has answered: an impossible objective is closed; a finished one is checked for certain; otherwise the objective is confirmed possible. */
function asked(st, o) {
  if (o.type === KINDS.indexOf('impossible')) {
    st.pendingStop = o.uid
    return
  }
  if (done(o) && o.defect) {
    o.defect = false
    o.verified = false // an earlier check had missed it
    o.progress = Math.max(0, o.progress - 1)
    st.lastResult = -1
  } else if (done(o)) {
    o.verified = true
    st.lastResult = 1
  } else {
    o.confirmed = true
    st.lastResult = 1
  }
}

/** Verify: a check that usually finds a hidden defect; it can miss. */
export function verify(st, o) {
  if (o.defect && st.a.chance(0.9)) {
    o.defect = false
    o.progress = Math.max(0, o.progress - 1)
    st.lastResult = -1
    o.fails++
  } else {
    o.verified = true
    st.lastResult = 1
  }
}

export function reuse(st, o) {
  const ok = st.a.chance(0.95)
  if (ok) {
    o.progress = o.work
    if (st.a.chance(0.08)) o.defect = true
  }
  st.lastResult = ok ? 1 : -1
  if (!ok) o.fails++
}

export const recoverNow = (st) => {
  const ok = st.a.chance(0.6)
  if (ok) st.down.tool = st.down.fast = st.down.strong = 0
  st.lastResult = ok ? 1 : -1
}
