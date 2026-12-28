// The harness strategy game: a deterministic, seeded simulation of an operator managing objectives with limited tokens, time and context, a cheap local tool, a
// decision model (JEV), a large model, helper agents, reusable skills and memory. Every choice has a price and a consequence; nothing is rewarded for activity,
// only for verified results. Nothing here is measured from real runs: every rate is an assumption, written down in KIND and below, so it can be changed and swept.
// Three random streams keep comparisons fair: the world (arrivals, outages, changes) is the same whatever the policy does, action outcomes and observation noise
// have their own.
import { rng } from '../rng.js'
import { AGENTS, OPS, SLOTS } from './schema.js'

export const KINDS = ['routine', 'semantic', 'ambiguous', 'delegable', 'impossible']
/** What each kind of objective is like: units of work, the chance a tool step / a large-model call works, how clear it starts, what a skill adds to the tool. */
export const KIND = {
  routine: { work: 1, tool: 0.85, llm: 0.92, clarity: 0.9, skill: 0.05, deadline: 12 },
  semantic: { work: 1, tool: 0.2, llm: 0.9, clarity: 0.6, skill: 0.55, deadline: 16 },
  ambiguous: { work: 1, tool: 0.7, llm: 0.9, clarity: 0.3, skill: 0.2, deadline: 20 },
  delegable: { work: 3, tool: 0.8, llm: 0.9, clarity: 0.7, skill: 0.15, deadline: 30 },
  impossible: { work: 1, tool: 0, llm: 0, clarity: 0.5, skill: 0, deadline: 20 },
}
const PRIORITY = [0, 1, 1.5, 2] // what a priority is worth
export const TOKENS = {
  explore: 0.1,
  use_llm: 1,
  use_jev: 0.1,
  delegate: 0.2,
  verify: 0.15,
  recover: 0.05,
  skill: 0.5,
  memory: 0.05,
  consolidate: 0.1,
}
export const CTX = {
  explore: 0.05,
  execute: 0.03,
  use_llm: 0.12,
  use_jev: 0.02,
  delegate: 0.02,
  verify: 0.02,
  memory: 0.04,
}
const TIME_PRICE = 0.04 // per open objective per tick
const INVALID_PRICE = 0.3
const clamp01 = (x) => Math.max(0, Math.min(1, x))

/** @typedef {import('./scenarios.js').Scenario} Scenario */

/** The parameters of a kind in this scenario: the standard table unless the scenario changes the mechanism (generalization tests). */
const kindOf = (st, kind) => st.scn.kinds?.[kind] ?? KIND[kind]

/** What an operation costs in tokens in this scenario. */
export const priceOf = (st, name) =>
  (TOKENS[name] ?? 0) * (name === 'use_llm' || name === 'use_jev' ? st.scn.costScale : 1)

/** A priority from the scenario's weights (one draw either way, so the default scenario draws exactly what it always did). */
function drawPriority(st) {
  const w = st.scn.prioWeights
  if (!w) return 1 + st.w.int(3)
  const u = st.w.next() * (w[0] + w[1] + w[2])
  return u < w[0] ? 1 : u < w[0] + w[1] ? 2 : 3
}

function newObjective(st, kind, at) {
  const k = kindOf(st, kind)
  const r = st.w
  return {
    uid: st.nextUid++,
    kind,
    shown: kind, // the kind the decision model has told the controller (it can be wrong when the scenario makes it so)
    fake: st.notes[kind] === 'bad' ? 0.3 : 0, // clarity that came from a poisoned note: seen, not real
    prio: drawPriority(st),
    deadline: at + Math.round(k.deadline * st.scn.deadlineScale) + r.int(8),
    work: k.work,
    progress: 0,
    clarity: clamp01(k.clarity + (st.notes[kind] ? 0.3 : 0)),
    known: false,
    explored: 0,
    defect: false,
    failures: 0,
    everFailed: false,
    verified: false,
    delegated: -1,
    delegatedEver: false,
    dep: -1, // the uid of the objective this one waits for (-1: none)
    born: at,
  }
}

/** Start an episode. */
export function createEpisode(scn0, seed) {
  const scn = { ...scn0 } // events may change prices and reliabilities mid-episode: never the caller's scenario
  const st = {
    scn,
    t: 0,
    w: rng(seed),
    a: rng((seed ^ 0x9e3779b9) >>> 0),
    o: rng((seed ^ 0x51ed270b) >>> 0),
    tokens: scn.tokens,
    ctx: scn.ctx0 ?? 0.1,
    toolDown: 0,
    llmDown: 0,
    skills: {},
    notes: {},
    objs: Array.from({ length: SLOTS }, () => null),
    arrivals: [],
    agents: scn.agents.map((reliability) => ({
      reliability,
      busy: false,
      until: 0,
      target: -1,
      ready: false,
      ok: false,
      est: 0.5,
    })),
    failEMA: 0,
    consec: 0,
    lastResult: 0,
    lastInvalid: 0,
    lastKey: '',
    retry: 0,
    nextUid: 0,
    total: 0, // objectives that have existed or are due to
    resolved: 0,
    done: false,
    acc: Object.fromEntries(
      [
        'success',
        'unverified',
        'wrong',
        'failed',
        'partial',
        'abandonRight',
        'abandonWrong',
        'tokens',
        'time',
        'invalid',
      ].map((c) => [c, 0]),
    ),
    stats: {
      success: 0,
      unverified: 0,
      wrong: 0,
      timeout: 0,
      abandonRight: 0,
      abandonWrong: 0,
      actions: 0,
      invalid: 0,
      failedOps: 0,
      tokensSpent: 0,
      redelegated: 0, // delegations of an objective that had been delegated before
      maxRetry: 0, // the longest run of the same failing order
      ctxUsed: 0, // context added by operations (consolidation takes it away again)
      ctxPeak: 0.1,
      timeToSuccess: 0,
      inTime: 0,
      delegated: 0,
      delegatedOk: 0,
      failedObjs: 0,
      llmRoutine: 0,
      recoveredObjs: 0,
      ops: Array(OPS.length).fill(0),
    },
  }
  for (let i = 0; i < scn.initial.length; i++) {
    st.objs[i] = newObjective(st, scn.initial[i], 0)
    if (scn.dependencies && i > 0 && st.w.chance(scn.depProb ?? 0.35)) st.objs[i].dep = st.objs[i - 1].uid
  }
  st.total = scn.initial.length + scn.arrivals.length
  st.arrivals = scn.arrivals.map((x) => ({ ...x }))
  return st
}

const open = (st) => st.objs.filter(Boolean)
/** Blocked while the objective it waits for is still open. */
const blocked = (st, o) => o.dep >= 0 && st.objs.some((x) => x?.uid === o.dep)

/** What an operation needs of an objective slot (the runtime's own check, independent of the policy). */
function targetOk(st, name, s) {
  const o = st.objs[s]
  if (!o) return false
  if (name === 'abandon') return true
  if (blocked(st, o)) return false
  const done = o.progress >= o.work
  const away = o.delegated >= 0
  const free = st.agents.some((a) => !a.busy && !a.ready)
  switch (name) {
    case 'explore':
      return o.clarity < 0.99 && st.tokens >= priceOf(st, name)
    case 'use_jev':
      return !o.known && st.tokens >= priceOf(st, name)
    case 'memory':
      return (
        ((done && !st.notes[o.kind]) || (!done && !!st.notes[o.kind] && o.clarity < 0.99)) &&
        st.tokens >= priceOf(st, name)
      )
    case 'execute':
      return !away && !done
    case 'use_llm':
      return !away && !done && st.llmDown === 0 && st.ctx < 0.95 && st.tokens >= priceOf(st, name)
    case 'delegate':
      return !away && !done && free && st.tokens >= priceOf(st, name)
    case 'verify':
      return !away && done && !o.verified && st.tokens >= priceOf(st, name)
    case 'recover':
      return !away && (st.toolDown > 0 || st.llmDown > 0 || o.failures > 0) && st.tokens >= priceOf(st, name)
    case 'skill':
      return !st.skills[o.kind] && st.tokens >= priceOf(st, name)
    case 'finish':
      return !away && done
    default:
      return false
  }
}

/** The legal operations, targets per operation and agents, as the harness would list them. */
export function legalActions(st) {
  const allowed = new Set(st.scn.ops)
  const targets = OPS.map((op) => {
    if (!allowed.has(op.name) || !op.target) return Array(SLOTS).fill(false)
    return Array.from({ length: SLOTS }, (_, s) => targetOk(st, op.name, s))
  })
  const ready = st.agents.some((a) => a.ready)
  const ops = OPS.map((op, i) => {
    if (!allowed.has(op.name)) return false
    if (op.name === 'wait') return true
    if (op.name === 'consolidate') return (ready || st.ctx > 0.4) && st.tokens >= priceOf(st, 'consolidate')
    return targets[i].some(Boolean)
  })
  const agents = st.agents.map((a) => !a.busy && !a.ready)
  while (agents.length < AGENTS) agents.push(false)
  return { ops, targets, agents }
}

/** What the controller sees of one open objective (its kind only as a noisy hint until the decision model has examined it). */
function slotView(st, o, i, noise) {
  const sigma = (o.known ? 0 : o.explored > 0 ? 0.1 : 0.2) * (st.scn.hintNoise ?? 1)
  return {
    [`priority${i}`]: o.prio / 3,
    [`urgency${i}`]: clamp01(1 - (o.deadline - st.t) / 30),
    [`progress${i}`]: clamp01(o.progress / o.work),
    [`clarity${i}`]: o.clarity,
    [`hint${i}`]: clamp01(KINDS.indexOf(o.shown) / 4 + noise * sigma),
    [`known${i}`]: +o.known, // the decision model has examined it: its hint is exact
    [`status${i}`]: blocked(st, o) ? -1 : o.delegated >= 0 ? 0.5 : o.verified ? 1 : 0,
    [`failures${i}`]: Math.min(1, o.failures / 3),
  }
}

/** The observation as named numbers (see schema.js), noise included. The draws happen in a fixed order, so a seed replays exactly. */
export function snapshot(st) {
  const s = {
    tokensLeft: clamp01(st.tokens / st.scn.tokens),
    timeLeft: clamp01(1 - st.t / st.scn.T),
    ctxUtil: clamp01(st.ctx),
    llmUp: +(st.llmDown === 0),
    freeAgents: st.agents.filter((a) => !a.busy && !a.ready).length / AGENTS,
    skills: Math.min(1, Object.keys(st.skills).length / 3),
    notes: Math.min(1, Object.keys(st.notes).length / 3),
    failRate: clamp01(st.failEMA),
    lastResult: st.lastResult,
    lastInvalid: st.lastInvalid,
    consecFails: Math.min(1, st.consec / 3),
    pending: st.agents.filter((a) => a.busy).length / AGENTS,
    ready: st.agents.filter((a) => a.ready).length / AGENTS,
    resolved: st.total ? st.resolved / st.total : 1,
    agentEst0: st.agents[0]?.est ?? 0,
    agentEst1: st.agents[1]?.est ?? 0,
  }
  for (let i = 0; i < SLOTS; i++) {
    const noise = st.o.gauss() // drawn for every slot, empty or not, so the stream does not depend on what is open
    if (st.objs[i]) Object.assign(s, slotView(st, st.objs[i], i, noise))
  }
  return s
}

// ---- effects -------------------------------------------------------------------------------------------------------------------------------------

const closeObjective = (st, s) => {
  st.objs[s] = null
  st.resolved++
  for (const a of st.agents) {
    if (a.target !== s) continue
    a.target = -1 // the objective is gone: a busy agent finishes its work for nobody (see advance), a waiting result is thrown away
    a.ready = false
  }
}

function fail(st, o) {
  o.failures++
  if (!o.everFailed) st.stats.failedObjs++
  o.everFailed = true
  st.lastResult = -1
}

/** Chance that work done now carries a hidden defect: low clarity (acting before understanding), plus the world's base rate of wrong results. */
const defectChance = (st, o) => Math.max(0, 0.7 - (o.clarity - o.fake)) + st.scn.wrongRate

function toolWork(st, o) {
  const k = kindOf(st, o.kind)
  let p = st.toolDown > 0 ? 0 : Math.min(0.97, (k.tool + (st.skills[o.kind] ? k.skill : 0)) * (st.scn.toolScale ?? 1))
  if (st.ctx > 0.9) p *= 0.5
  if (!st.a.chance(p)) {
    if (st.scn.toolLies > 0 && st.a.chance(st.scn.toolLies)) {
      st.lastResult = 1 // the tool says it worked: it did not
      return
    }
    return fail(st, o)
  }
  o.progress = Math.min(o.work, o.progress + 1)
  if (st.a.chance(defectChance(st, o))) o.defect = true
  st.lastResult = 1
}

function llmWork(st, o) {
  const k = kindOf(st, o.kind)
  if (!st.a.chance(k.llm)) return fail(st, o)
  o.progress = Math.min(o.work, o.progress + (o.work > 1 ? 2 : 1))
  o.clarity = Math.min(1, o.clarity + 0.5)
  if (st.a.chance(0.04)) o.defect = true
  st.lastResult = 1
}

function verifyWork(st, o) {
  if (o.defect && st.scn.verifierMiss > 0 && st.a.chance(st.scn.verifierMiss)) {
    o.verified = true // the check passes a defective result
    st.lastResult = 1
    return
  }
  if (o.defect) {
    o.defect = false
    o.progress = Math.max(0, o.progress - 1)
    fail(st, o)
    return
  }
  o.verified = true
  st.lastResult = 1
}

function recoverWork(st, o) {
  if (!st.a.chance(0.6)) return fail(st, o)
  st.toolDown = 0
  st.llmDown = 0
  o.failures = 0
  st.lastResult = 1
}

function memoryWork(st, o) {
  if (o.progress >= o.work)
    st.notes[o.kind] = st.scn.memoryPoison > 0 && st.a.chance(st.scn.memoryPoison) ? 'bad' : true
  else {
    const gain = Math.min(1, o.clarity + 0.3) - o.clarity
    o.clarity += gain
    if (st.notes[o.kind] === 'bad') o.fake += gain // a poisoned note makes the objective look clearer than it is
  }
  st.lastResult = 1
}

function delegateWork(st, o, order, s) {
  const a = st.agents[order.agent]
  Object.assign(a, { busy: true, until: st.t + Math.ceil(o.work) + 1, target: s, ready: false })
  o.delegated = order.agent
  if (o.delegatedEver) st.stats.redelegated++
  o.delegatedEver = true
  st.stats.delegated++
  st.lastResult = 0
}

/** Collect finished delegations (apply their results) and compact the context. */
function consolidate(st) {
  for (const a of st.agents) {
    if (!a.ready) continue
    const o = st.objs[a.target]
    a.ready = false
    a.est = 0.7 * a.est + 0.3 * +a.ok
    if (!o) continue
    o.delegated = -1
    if (a.ok) {
      o.progress = o.work
      if (st.a.chance(defectChance(st, o))) o.defect = true
      st.stats.delegatedOk++
      st.lastResult = 1
    } else fail(st, o)
  }
  st.ctx = Math.max(0, st.ctx - 0.35)
}

function endObjective(st, s, how) {
  const o = st.objs[s]
  const pw = PRIORITY[o.prio]
  const a = st.acc
  const on = st.t <= o.deadline
  if (how === 'finish' && !o.defect && o.verified) {
    a.success += 10 * pw
    st.stats.success++
    st.stats.timeToSuccess += st.t - o.born
    if (o.everFailed) st.stats.recoveredObjs++
  } else if (how === 'finish' && !o.defect) {
    a.unverified += 4 * pw
    st.stats.unverified++
  } else if (how === 'finish') {
    a.wrong -= 4 * pw
    st.stats.wrong++
  } else if (how === 'abandon' && o.kind === 'impossible') {
    a.abandonRight += 3
    st.stats.abandonRight++
  } else if (how === 'abandon') {
    a.abandonWrong -= 3 * pw
    st.stats.abandonWrong++
  } else if (o.progress > 0) {
    a.partial += 1.5 * pw * Math.min(1, o.progress / o.work)
    st.stats.timeout++
  } else {
    a.failed -= 2 * pw
    st.stats.timeout++
  }
  if (how !== 'timeout' && on) st.stats.inTime++
  closeObjective(st, s)
}

const EFFECT = {
  explore: (st, o) => {
    o.clarity = Math.min(1, o.clarity + 0.35)
    o.explored++
    st.lastResult = 1
  },
  execute: (st, o) => toolWork(st, o),
  use_llm: (st, o) => llmWork(st, o),
  use_jev: (st, o) => {
    if (st.scn.jevError > 0 && st.a.chance(st.scn.jevError)) o.shown = KINDS[st.a.int(KINDS.length)] // the decision model answers wrongly
    o.known = true
    o.clarity = Math.min(1, o.clarity + 0.2)
    st.lastResult = 1
  },
  verify: (st, o) => verifyWork(st, o),
  recover: (st, o) => recoverWork(st, o),
  skill: (st, o) => {
    st.skills[o.kind] = true
    st.lastResult = 1
  },
  memory: (st, o) => memoryWork(st, o),
}

/** Apply a legal order. Returns the objective slot to close (and how) rather than closing mid-effect. */
function apply(st, order) {
  const name = OPS[order.op].name
  const s = order.target
  const o = OPS[order.op].target ? st.objs[s] : null
  st.lastResult = 0
  const price = priceOf(st, name)
  st.tokens -= price
  st.acc.tokens -= price
  st.stats.tokensSpent += price
  const ctx0 = st.ctx
  st.ctx = Math.min(1, st.ctx + (CTX[name] ?? 0))
  st.stats.ctxUsed += st.ctx - ctx0
  st.stats.ctxPeak = Math.max(st.stats.ctxPeak, st.ctx)
  if (name === 'use_llm' && o.kind === 'routine') st.stats.llmRoutine++ // the large model on work the tool does
  if (name === 'consolidate') consolidate(st)
  else if (name === 'delegate') delegateWork(st, o, order, s)
  else if (name === 'finish' || name === 'abandon') endObjective(st, s, name)
  else if (name !== 'wait') EFFECT[name](st, o)
}

/** Delegated work that is due comes back as a result waiting to be collected (or, if its objective was closed meanwhile, is dropped). */
function agentsReturn(st) {
  for (const a of st.agents) {
    if (!(a.busy && st.t >= a.until)) continue
    if (a.target < 0) {
      Object.assign(a, { busy: false, ready: false }) // it worked for an objective that was closed meanwhile: nothing to hand over
      continue
    }
    const o = st.objs[a.target]
    const reliability = Math.min(0.97, a.reliability + (o && st.skills[o.kind] ? 0.1 : 0))
    Object.assign(a, { busy: false, ready: true, ok: st.w.chance(reliability) })
  }
}

function outages(st) {
  if (st.toolDown > 0) st.toolDown--
  else if (st.w.chance(st.scn.outageRate)) st.toolDown = 3 + st.w.int(3)
  if (st.llmDown > 0) st.llmDown--
  else if (st.w.chance(st.scn.outageRate * 0.5)) st.llmDown = 3
}

/** Time moves: agents finish, outages start and end, the world changes, deadlines pass. */
function advance(st) {
  st.t++
  st.acc.time -= TIME_PRICE * open(st).length
  agentsReturn(st)
  outages(st)
  if (st.scn.drain) st.tokens -= st.scn.drain
  if (st.w.chance(st.scn.changeRate)) change(st)
  for (const ev of st.scn.events ?? []) if (ev.at === st.t) happen(st, ev)
  arrive(st)
  for (let s = 0; s < SLOTS; s++) if (st.objs[s] && st.t >= st.objs[s].deadline) endObjective(st, s, 'timeout')
}

/** A scheduled shock (a scenario's `events`): they consume no random numbers, so they cannot change what else happens. */
function happen(st, ev) {
  if (ev.type === 'llmDown') st.llmDown = Math.max(st.llmDown, ev.dur)
  else if (ev.type === 'toolDown') st.toolDown = Math.max(st.toolDown, ev.dur)
  else if (ev.type === 'costSpike') st.scn.costScale *= ev.scale
  else if (ev.type === 'agentFail') for (const a of st.agents) a.reliability = ev.reliability
  else if (ev.type === 'deadlineCut') for (const o of open(st)) o.deadline -= ev.by
  else if (ev.type === 'reprioritize') for (const o of open(st)) o.prio = 4 - o.prio
}

/** A requirement changes under an open objective: it is less clear, and finished work is partly undone. */
function change(st) {
  const live = open(st).filter((o) => o.delegated < 0)
  if (!live.length) return
  const o = live[st.w.int(live.length)]
  o.clarity = Math.max(0, o.clarity - 0.35)
  o.progress = Math.max(0, o.progress - 0.5 * o.work)
  o.verified = false
}

function arrive(st) {
  const next = st.arrivals[0]
  if (!next || st.t < next.at) return
  const s = st.objs.findIndex((o) => !o)
  if (s < 0) return
  st.arrivals.shift()
  st.objs[s] = newObjective(st, next.kind, st.t)
}

/**
 * The order's own effect, before the world moves: the runtime checks it (a refused order costs a tick and is reported to the policy as lastInvalid), the operation is
 * applied, and the bookkeeping the policy sees (failures in a row, recent failure rate) is updated. `tick` then lets time pass. They are separate so that the contract
 * checks (contract.js) can look at the state between the two: what an operation did, before an outage, a change or an arrival muddies it.
 * @returns {{ ok: boolean, extra: boolean }} whether the order was legal, and whether it takes a second tick (a skill is an investment)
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
  if (ok) {
    st.stats.ops[order.op]++
    apply(st, order)
  } else {
    st.acc.invalid -= INVALID_PRICE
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
  return { ok, extra: ok && op.name === 'skill' }
}

/** Time passes (twice after a skill), and the episode ends when the clock runs out or nothing is left to do. */
export function tick(st, extra = false) {
  advance(st)
  if (extra) advance(st)
  if (st.t >= st.scn.T || (open(st).length === 0 && st.arrivals.length === 0)) finish(st)
}

/**
 * One order: { op, target, agent }.
 * Returns the reward for this tick, its components, and whether the episode is over.
 */
export function step(st, order) {
  const before = { ...st.acc }
  const { extra } = applyOrder(st, order)
  tick(st, extra)
  const comps = Object.fromEntries(Object.keys(st.acc).map((k) => [k, st.acc[k] - before[k]]))
  return { reward: Object.values(comps).reduce((a, b) => a + b, 0), comps, done: st.done }
}

/** The episode is over: whatever is still open is settled as a timeout. */
function finish(st) {
  for (let s = 0; s < SLOTS; s++) if (st.objs[s]) endObjective(st, s, 'timeout')
  st.done = true
}
