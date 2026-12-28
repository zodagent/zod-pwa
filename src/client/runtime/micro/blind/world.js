// The blind harness world: a deterministic, seeded simulation of an operator running a harness with limited tokens, time, context and quota, a local tool, fast and strong
// models, helper agents, skills, a result cache, routines, sub-tasks and a person it can ask. Everything the controller senses comes out of `observe`; everything hidden (the
// kind of each objective, secret defects, agent reliabilities, future arrivals) stays in the state and shows only through consequences. Nothing is rewarded for activity.
// Four random streams keep comparisons fair: the world (arrivals, outages), action outcomes, observation noise, and injected faults.
import { rng } from '../rng.js'
import { applyFault, driftPrices } from './faults.js'
import * as M from './machines.js'
import { CLASSES, OPS, SLOTS } from './protocol.js'

const { clamp01, done } = M
const VW = M.VALUE_WEIGHT

function newObjective(st, spec, at) {
  const k = M.KIND[M.KINDS[spec.type]]
  return {
    uid: st.nextUid++,
    type: spec.type, // HIDDEN
    cls: spec.cls, // observable label
    key: spec.key, // observable repeat key
    value: spec.value, // 1..3
    scale: spec.scale, // observable descriptor, fixed at creation, correlated with the hidden work
    work: k.work, // HIDDEN
    progress: 0,
    defect: false, // HIDDEN
    verified: false,
    confirmed: false,
    stored: false,
    fl: null, // an asynchronous step in flight: { op, until, ok, agent }
    born: at,
    deadline: at + spec.deadlineIn,
    h: { cheapTried: 0, cheapFail: 0, strongTried: 0, strongFail: 0, agentTried: 0, agentFail: 0 },
    fails: 0,
    split: false,
    pending: 0,
    isChild: false,
    parent: -1,
    dep: -1,
  }
}

export function createEpisode(scn0, seed) {
  const scn = { ...scn0, faults: { ...scn0.faults } } // faults and drift may change prices mid-episode: never the caller's scenario
  const st = {
    scn,
    t: 0,
    w: rng(seed),
    a: rng((seed ^ 0x9e3779b9) >>> 0),
    o: rng((seed ^ 0x51ed270b) >>> 0),
    f: rng((seed ^ 0x2c1b3c6d) >>> 0),
    tokens: scn.tokens,
    ctx: 0.1,
    quota: scn.quota,
    asks: M.ASKS,
    price: { ...scn.price },
    down: { tool: 0, fast: 0, strong: 0 },
    agents: scn.agentsRel.map((rel) => ({ rel, busy: false, uid: -1 })),
    skills: {},
    cache: {},
    seen: {},
    routines: {},
    clsEst: Array.from({ length: CLASSES }, () => ({ cheap: 0.5, strong: 0.5 })),
    objs: Array.from({ length: SLOTS }, () => null),
    backlog: [],
    pending: scn.arrivals.map((x) => ({ ...x })),
    bounces: [],
    bounceSig: 0,
    pendingStop: -1,
    lastResult: 0,
    lastInvalid: 0,
    consec: 0,
    failEMA: 0,
    lastKey: '',
    retry: 0,
    nextUid: 0,
    total: scn.initial.length + scn.arrivals.length,
    resolved: 0,
    done: false,
    acc: Object.fromEntries(
      ['completed', 'bounced', 'timeout', 'stopped', 'tokens', 'time', 'invalid'].map((c) => [c, 0]),
    ),
    stats: {
      actions: 0,
      invalid: 0,
      failedOps: 0,
      tokensSpent: 0,
      maxRetry: 0,
      completed: 0,
      bounced: 0,
      timeout: 0,
      stopped: 0,
      stoppedImpossible: 0,
      vanished: 0,
      routineHandled: 0,
      ops: Array(OPS.length).fill(0),
      unitsWasted: 0,
      faults: {},
    },
  }
  scn.initial.forEach((spec, i) => {
    st.objs[i] = newObjective(st, spec, 0)
    st.seen[spec.key] = true
    if (scn.depProb > 0 && i > 0 && st.w.chance(scn.depProb)) st.objs[i].dep = st.objs[i - 1].uid
  })
  return st
}

const open = (st) => st.objs.filter(Boolean)
const freeSlots = (st) => st.objs.filter((o) => !o).length
const blocked = (st, o) => (o.split && o.pending > 0) || (o.dep >= 0 && st.objs.some((x) => x?.uid === o.dep))
const freeAgent = (st) => st.agents.findIndex((a) => !a.busy)

/** What an order needs of an objective slot: the harness's own legality rule, independent of the policy. */
function targetOk(st, name, s) {
  const o = st.objs[s]
  if (!o) return false
  if (name === 'stop') return true
  const idle = !o.fl && !blocked(st, o)
  const finished = done(o)
  const t = st.tokens
  switch (name) {
    case 'tool':
      return idle && !finished && st.down.tool === 0
    case 'fast':
      return idle && !finished && st.down.fast === 0 && t >= M.priceOf(st, 'fast')
    case 'strong':
      return idle && !finished && st.down.strong === 0 && st.quota > 0 && st.ctx < 0.95 && t >= M.priceOf(st, 'strong')
    case 'agent':
      return idle && !finished && freeAgent(st) >= 0 && t >= M.priceOf(st, 'agent')
    case 'verify':
      return idle && finished && !o.verified && !o.isChild && t >= M.PRICE.verify
    case 'finish':
      return idle && finished && !o.isChild
    case 'learn_skill':
      return !o.fl && !st.skills[o.cls] && t >= M.PRICE.skill
    case 'decompose':
      return idle && !finished && !o.split && !o.isChild && t >= M.PRICE.decompose && freeSlots(st) >= 1
    case 'cache_store':
      return idle && finished && !o.stored && !o.isChild && t >= M.PRICE.cacheStore
    case 'cache_reuse':
      return idle && !!st.cache[o.key] && o.progress === 0 && !o.isChild && t >= M.PRICE.cacheReuse
    case 'routine':
      return !!st.routines[o.cls] || (Object.keys(st.routines).length < M.MAX_ROUTINES && t >= M.PRICE.routine)
    case 'ask_person':
      return !o.fl && st.asks > 0 && t >= M.PRICE.ask
    default:
      return false
  }
}

/** The legal operations, targets per operation and agents, as the harness would list them. */
export function legalActions(st) {
  const allowed = new Set(st.scn.ops)
  const targets = OPS.map((op) =>
    op.target && allowed.has(op.name)
      ? Array.from({ length: SLOTS }, (_, s) => targetOk(st, op.name, s))
      : Array(SLOTS).fill(false),
  )
  const anyDown = st.down.tool + st.down.fast + st.down.strong > 0
  const ops = OPS.map((op, i) => {
    if (!allowed.has(op.name)) return false
    if (op.name === 'wait') return true
    if (op.name === 'recover') return anyDown && st.tokens >= M.PRICE.recover
    if (op.name === 'compact') return st.ctx > 0.3 && st.tokens >= M.PRICE.compact
    return targets[i].some(Boolean)
  })
  const agents = st.agents.map((a) => !a.busy)
  while (agents.length < 2) agents.push(false)
  return { ops, targets, agents }
}

/** What the controller senses of one open objective. Only observable fields are read here; the hidden ones (kind, work, defect) never are. */
function slotView(st, o, i, noise) {
  const sc = st.scn
  const reported = clamp01(Math.min(1, o.progress / o.work) + (sc.progNoise ? noise * sc.progNoise : 0))
  const lie = sc.faults.lieProgress > 0 && o.lie ? o.lieValue : reported
  const status = blocked(st, o) ? -1 : o.fl ? 0.33 : o.verified ? 1 : done(o) ? 0.66 : 0
  const est = st.clsEst[o.cls]
  const view = {
    [`present${i}`]: 1,
    [`value${i}`]: sc.haveValue ? o.value / 3 : 0,
    [`slack${i}`]: clamp01((o.deadline - st.t) / 40),
    [`progress${i}`]: sc.haveProgress ? lie : 0,
    [`scale${i}`]: sc.haveScale ? clamp01(o.scale + noise * sc.scaleNoise) : 0,
    [`status${i}`]: status,
    [`repeat${i}`]: st.cache[o.key] ? 1 : st.seen[o.key] ? 0.5 : 0,
    [`confirmed${i}`]: +o.confirmed,
    [`cheapTried${i}`]: Math.min(1, o.h.cheapTried / 3),
    [`cheapFail${i}`]: Math.min(1, o.h.cheapFail / 3),
    [`strongTried${i}`]: Math.min(1, o.h.strongTried / 3),
    [`strongFail${i}`]: Math.min(1, o.h.strongFail / 3),
    [`agentTried${i}`]: Math.min(1, o.h.agentTried / 3),
    [`agentFail${i}`]: Math.min(1, o.h.agentFail / 3),
    [`clsCheap${i}`]: est.cheap,
    [`clsStrong${i}`]: est.strong,
    [`skill${i}`]: +!!st.skills[o.cls],
  }
  for (let k = 0; k < 5; k++) view[`oracle${i}_${k}`] = +(o.type === k)
  return view
}

/** The observation as named numbers (protocol.js), noise included. The draws happen in a fixed order, so a seed replays exactly. */
export function observe(st) {
  const sc = st.scn
  const s = {
    tokensLeft: clamp01(st.tokens / sc.tokens),
    timeLeft: clamp01(1 - st.t / sc.T),
    ctxFill: clamp01(st.ctx),
    quotaLeft: sc.quota ? clamp01(st.quota / sc.quota) : 0,
    upTool: +(st.down.tool === 0),
    upFast: +(st.down.fast === 0),
    upStrong: +(st.down.strong === 0),
    freeAgents: st.agents.filter((a) => !a.busy).length / st.agents.length,
    backlog: Math.min(1, st.backlog.length / M.BACKLOG),
    failRate: clamp01(st.failEMA),
    consecFails: Math.min(1, st.consec / 3),
    lastResult: st.lastResult,
    lastInvalid: st.lastInvalid,
    bounce: Math.min(1, st.bounceSig / M.LATENCY.bounce),
    routines: Object.keys(st.routines).length / M.MAX_ROUTINES,
    skills: Math.min(1, Object.keys(st.skills).length / CLASSES),
    cacheFill: Math.min(1, Object.keys(st.cache).length / 4),
    priceFast: sc.havePrice ? clamp01(st.price.fast / 3) : 0,
    priceStrong: sc.havePrice ? clamp01(st.price.strong / 3) : 0,
    priceAgent: sc.havePrice ? clamp01(st.price.agent / 3) : 0,
    haveValue: +sc.haveValue,
    haveScale: +sc.haveScale,
    haveProgress: +sc.haveProgress,
    havePrice: +sc.havePrice,
  }
  for (let i = 0; i < SLOTS; i++) {
    const noise = st.o.gauss() // drawn for every slot, empty or not, so the stream does not depend on what is open
    if (st.objs[i]) Object.assign(s, slotView(st, st.objs[i], i, noise))
  }
  return s
}

// ---- closing, arriving, bookkeeping ----------------------------------------------------------------------------------------------------------------------

/** Close the objective in slot `s`: cancel what is in flight for it, release its agent, close its sub-tasks, and tell its parent. `how` says why. */
export function closeObjective(st, s, how) {
  const o = st.objs[s]
  if (o.fl?.agent >= 0) Object.assign(st.agents[o.fl.agent], { busy: false, uid: -1 })
  o.fl = null
  st.objs[s] = null
  if (o.split) for (let c = 0; c < SLOTS; c++) if (st.objs[c]?.parent === o.uid) closeObjective(st, c, 'cascade')
  const parent = o.isChild ? st.objs.find((x) => x?.uid === o.parent) : null
  if (parent) {
    parent.pending--
    if (how === 'childDone') {
      parent.progress = Math.min(parent.work, parent.progress + 1)
      parent.defect = parent.defect || o.defect
    }
  }
  if (!o.isChild) st.resolved++
}

const pay = (st, key, amount) => {
  st.acc[key] += amount
}

/** An objective settles: completed (reward now; a hidden defect bounces back later), stopped, timed out or vanished. */
function settle(st, s, how) {
  const o = st.objs[s]
  const v = VW[o.value] ?? 1
  if (how === 'completed') {
    pay(st, 'completed', M.REWARD.complete * v)
    st.stats.completed++
    if (o.defect) st.bounces.push({ at: st.t + M.LATENCY.bounce, v })
  } else if (how === 'stopped') {
    pay(st, 'stopped', -M.REWARD.stop * v)
    if (!o.isChild) st.stats.stopped++
    if (!o.isChild && o.type === M.KINDS.indexOf('impossible')) st.stats.stoppedImpossible++
  } else if (how === 'timeout' && !o.isChild) {
    pay(st, 'timeout', -M.REWARD.timeout * v)
    st.stats.timeout++
  } else if (how === 'vanish') st.stats.vanished++
  closeObjective(st, s, how)
}

function place(st, spec, at) {
  const o = newObjective(st, spec, at)
  st.seen[spec.key] = true
  const handled = st.routines[o.cls] && st.down.tool === 0 && st.a.chance(M.chanceOf(st, o, 'tool'))
  if (handled) {
    st.stats.routineHandled++
    pay(st, 'completed', M.REWARD.complete * (VW[o.value] ?? 1))
    st.stats.completed++
    st.resolved++
    if (st.a.chance(M.defectOf(st, o, 'tool'))) st.bounces.push({ at: st.t + M.LATENCY.bounce, v: VW[o.value] ?? 1 })
    return
  }
  const free = st.objs.findIndex((x) => !x)
  if (free >= 0) st.objs[free] = o
  else if (st.backlog.length < M.BACKLOG) st.backlog.push(o)
  else {
    pay(st, 'timeout', -M.REWARD.timeout * (VW[o.value] ?? 1))
    st.stats.timeout++
    st.resolved++
  }
}

// ---- orders ------------------------------------------------------------------------------------------------------------------------------------------------

const spend = (st, price, ctx = 0) => {
  st.tokens -= price
  st.acc.tokens -= price
  st.stats.tokensSpent += price
  st.ctx = Math.min(1, st.ctx + ctx)
}

const EFFECT = {
  wait: () => {},
  tool: (st, o) => {
    spend(st, 0, M.CTX.tool)
    M.instant(st, o, 'tool')
  },
  fast: (st, o) => {
    spend(st, M.priceOf(st, 'fast'), M.CTX.fast)
    M.instant(st, o, 'fast')
  },
  strong: (st, o) => {
    spend(st, M.priceOf(st, 'strong'), M.CTX.strong)
    st.quota--
    M.launch(st, o, 'strong', -1)
  },
  agent: (st, o, order) => {
    spend(st, M.priceOf(st, 'agent'), M.CTX.agent)
    M.launch(st, o, 'agent', order.agent)
  },
  verify: (st, o) => {
    spend(st, M.PRICE.verify, M.CTX.verify)
    M.verify(st, o)
  },
  recover: (st) => {
    spend(st, M.PRICE.recover)
    M.recoverNow(st)
  },
  compact: (st) => {
    spend(st, M.PRICE.compact)
    st.ctx = Math.max(0, st.ctx - 0.4)
    st.lastResult = 1
  },
  finish: (st, _o, order) => settle(st, order.target, 'completed'),
  stop: (st, _o, order) => settle(st, order.target, 'stopped'),
  learn_skill: (st, o) => {
    spend(st, M.PRICE.skill, M.CTX.skill)
    st.skills[o.cls] = true
    st.lastResult = 1
  },
  decompose: (st, o) => decompose(st, o),
  cache_store: (st, o) => {
    spend(st, M.PRICE.cacheStore)
    st.cache[o.key] = true
    o.stored = true
    st.lastResult = 1
  },
  cache_reuse: (st, o) => {
    spend(st, M.PRICE.cacheReuse)
    M.reuse(st, o)
  },
  routine: (st, o) => {
    if (st.routines[o.cls]) delete st.routines[o.cls]
    else {
      spend(st, M.PRICE.routine)
      st.routines[o.cls] = true
    }
    st.lastResult = 1
  },
  ask_person: (st, o) => {
    spend(st, M.PRICE.ask)
    st.asks--
    o.fl = { op: 'ask', until: st.t + M.LATENCY.ask, ok: true, agent: -1 }
  },
}

/** Split an objective's remaining work into sub-tasks in free slots; an objective that has only one unit of work cannot be split (the order fails, and costs). */
function decompose(st, o) {
  spend(st, M.PRICE.decompose)
  const remaining = Math.ceil(o.work - o.progress - 1e-9)
  const n = Math.min(remaining, freeSlots(st))
  if (o.work < 2 || n < 1) {
    st.lastResult = -1
    o.fails++
    return
  }
  o.split = true
  o.pending = n
  for (let k = 0; k < n; k++) {
    const c = newObjective(
      st,
      { type: o.type, cls: o.cls, key: o.key, value: 0, scale: o.scale, deadlineIn: o.deadline - st.t },
      st.t,
    )
    Object.assign(c, { work: 1, isChild: true, parent: o.uid, value: 0 })
    st.objs[st.objs.findIndex((x) => !x)] = c
  }
  st.lastResult = 1
}

/**
 * The order's own effect, before the world moves: a refused order costs a tick and is reported (lastInvalid); a legal one is applied; the bookkeeping the policy sees is
 * updated. `tick` then lets time pass. They are separate so the contract can look at the state between the two.
 * @returns {{ ok: boolean }}
 */
export function applyOrder(st, order) {
  const legal = legalActions(st)
  const op = OPS[order?.op]
  const ok = !!(
    op &&
    legal.ops[order.op] &&
    (!op.target || legal.targets[order.op][order.target]) &&
    (!op.agent || legal.agents[order.agent])
  )
  st.stats.actions++
  st.lastInvalid = 0
  st.lastResult = 0
  if (ok) {
    st.stats.ops[order.op]++
    EFFECT[op.name](st, op.target ? st.objs[order.target] : null, order)
  } else {
    pay(st, 'invalid', -M.REWARD.invalid)
    st.stats.invalid++
    st.lastInvalid = 1
    st.lastResult = -1
  }
  if (st.lastResult < 0) st.stats.failedOps++
  st.consec = st.lastResult < 0 ? st.consec + 1 : 0
  st.failEMA = 0.8 * st.failEMA + 0.2 * +(st.lastResult < 0)
  const key = ok ? `${order.op}:${order.target}:${order.agent}` : 'refused'
  st.retry = st.lastResult < 0 ? (key === st.lastKey ? st.retry + 1 : 1) : 0
  st.lastKey = key
  st.stats.maxRetry = Math.max(st.stats.maxRetry, st.retry)
  return { ok }
}

// ---- time ------------------------------------------------------------------------------------------------------------------------------------------------

/** In-flight steps that are due arrive; finished sub-tasks hand their work to their parent. */
function deliver(st) {
  for (let s = 0; s < SLOTS; s++) {
    const o = st.objs[s]
    if (o?.fl && o.fl.until <= st.t) M.arrive(st, o)
  }
  if (st.pendingStop >= 0) {
    const s = st.objs.findIndex((x) => x?.uid === st.pendingStop)
    st.pendingStop = -1
    if (s >= 0) settle(st, s, 'stopped')
  }
  for (let s = 0; s < SLOTS; s++)
    if (st.objs[s]?.isChild && done(st.objs[s]) && !st.objs[s].fl) closeObjective(st, s, 'childDone')
}

function outages(st) {
  for (const m of ['tool', 'fast', 'strong']) {
    if (st.down[m] > 0) st.down[m]--
    else if (st.w.chance(st.scn.outage[m])) st.down[m] = 3 + st.w.int(3)
  }
}

function arrivals(st) {
  while (st.pending.length && st.pending[0].at <= st.t) place(st, st.pending.shift(), st.t)
  for (let s = 0; s < SLOTS && st.backlog.length; s++) if (!st.objs[s]) st.objs[s] = st.backlog.shift()
}

function upkeep(st) {
  for (const c of Object.keys(st.routines)) {
    if (st.tokens >= M.REWARD.upkeep) spend(st, M.REWARD.upkeep)
    else delete st.routines[c]
  }
}

/** Time moves: asynchronous steps arrive, outages start and end, the environment changes, faults strike, deadlines pass. */
function advance(st) {
  st.t++
  pay(st, 'time', -M.REWARD.time * open(st).filter((o) => !o.isChild).length)
  upkeep(st)
  deliver(st)
  outages(st)
  applyFault(st, settle)
  driftPrices(st)
  if (st.t % M.WINDOW === 0) st.quota = st.scn.quota
  if (st.scn.drain) st.tokens -= st.scn.drain
  st.bounceSig = Math.max(0, st.bounceSig - 1)
  for (const b of st.bounces.filter((x) => x.at <= st.t)) {
    pay(st, 'bounced', -M.REWARD.bounce * b.v)
    st.stats.bounced++
    st.bounceSig = M.LATENCY.bounce
  }
  st.bounces = st.bounces.filter((x) => x.at > st.t)
  arrivals(st)
  for (let s = 0; s < SLOTS; s++) if (st.objs[s] && st.t >= st.objs[s].deadline) settle(st, s, 'timeout')
}

/** Time passes; the episode ends when the clock runs out or nothing is left. At the end every pending bounce is applied (an audit: a defect does not escape by the clock). */
export function tick(st) {
  advance(st)
  const nothing = open(st).length === 0 && st.pending.length === 0 && st.backlog.length === 0
  if (st.t >= st.scn.T || nothing) finish(st)
}

function finish(st) {
  for (let s = 0; s < SLOTS; s++) if (st.objs[s]) settle(st, s, 'timeout')
  for (const o of st.backlog) {
    pay(st, 'timeout', -M.REWARD.timeout * (VW[o.value] ?? 1))
    st.stats.timeout++
    st.resolved++
  }
  st.backlog = []
  st.resolved += st.pending.length // arrivals that never came are not counted as failures, only as unsettled work
  st.pending = []
  for (const b of st.bounces) {
    pay(st, 'bounced', -M.REWARD.bounce * b.v)
    st.stats.bounced++
  }
  st.bounces = []
  st.done = true
}

/** One order: the effect and then time. Returns the reward for this tick, its components, and whether the episode is over. */
export function step(st, order) {
  const before = { ...st.acc }
  applyOrder(st, order)
  tick(st)
  const comps = Object.fromEntries(Object.keys(st.acc).map((k) => [k, st.acc[k] - before[k]]))
  return { reward: Object.values(comps).reduce((a, b) => a + b, 0), comps, done: st.done }
}

export const total = (st) => Object.values(st.acc).reduce((a, b) => a + b, 0)

/** The measures a benchmark reports for a finished episode (each defined in metrics.js). */
export function measures(st) {
  const x = st.stats
  const n = Math.max(1, st.total)
  return {
    score: total(st),
    completed: x.completed / n,
    bounced: x.bounced / n,
    timeout: x.timeout / n,
    stopped: x.stopped / n,
    stoppedImpossible: x.stoppedImpossible,
    tokens: x.tokensSpent,
    tokensPerCompleted: x.completed ? x.tokensSpent / x.completed : x.tokensSpent,
    actions: x.actions,
    invalid: x.invalid,
    invalidRate: x.invalid / Math.max(1, x.actions),
    failRate: x.failedOps / Math.max(1, x.actions),
    maxRetry: x.maxRetry,
    routineHandled: x.routineHandled,
    vanished: x.vanished,
    strongCalls: x.ops[OPS.findIndex((o) => o.name === 'strong')],
    askCalls: x.ops[OPS.findIndex((o) => o.name === 'ask_person')],
    objectives: st.total,
    nCompleted: x.completed,
    nBounced: x.bounced,
    nTimeout: x.timeout,
  }
}
