// The engineering contract of the blind world, in code (TigerStyle): invariants after every tick, what each order did (looked at after its effect and before the world moves),
// and `checkedStep`, which asserts both and throws a ContractViolation carrying what is needed to replay the failure. The checks read the state and never change it.
import * as M from './machines.js'
import { OPS, SLOTS } from './protocol.js'
import { applyOrder, legalActions, tick } from './world.js'

const EPS = 1e-9
const near = (a, b) => Math.abs(a - b) <= 1e-7

export class ContractViolation extends Error {
  /** @param {string[]} problems @param {Record<string, unknown>} where */
  constructor(problems, where) {
    super(`contract violated: ${problems.join('; ')}`)
    this.problems = problems
    this.where = where
  }
}

function objectProblems(st, o, need) {
  need(
    o.progress >= -EPS && o.progress <= o.work + EPS,
    `INV-OBJ uid ${o.uid} progress ${o.progress} outside [0, ${o.work}]`,
  )
  need(o.value >= 0 && o.value <= 3 && (o.isChild || o.value >= 1), `INV-OBJ uid ${o.uid} value ${o.value}`)
  const inFlightOk =
    o.fl === null ||
    (o.fl.until >= st.t && (o.fl.agent < 0 || (st.agents[o.fl.agent]?.busy && st.agents[o.fl.agent].uid === o.uid)))
  need(inFlightOk, `INV-FLIGHT uid ${o.uid} has an in-flight step that is late or has no agent`)
  need(!o.verified || o.progress >= o.work - EPS, `INV-VERIFIED uid ${o.uid} is verified but unfinished`)
  need(o.dep < o.uid, `INV-DEP uid ${o.uid} waits for ${o.dep}, which does not precede it`)
}

/** @returns {string[]} the invariants that do not hold; every message starts with the invariant's id. */
export function invariantProblems(st) {
  const bad = []
  const need = (ok, msg) => {
    if (!ok) bad.push(msg)
  }
  const { scn } = st
  const live = st.objs.filter(Boolean)
  need(st.t >= 0 && st.t <= scn.T, `INV-TIME t=${st.t} outside [0, ${scn.T}]`)
  need(
    Number.isFinite(st.tokens) && st.tokens >= -scn.drain * (scn.T + 1) - EPS,
    `INV-TOKENS tokens=${st.tokens} below what drain explains`,
  )
  need(
    near(st.tokens, scn.tokens - st.stats.tokensSpent - scn.drain * st.t - (st.exhausted ?? 0)),
    `INV-TOKENS the tokens do not add up: ${st.tokens}`,
  )
  need(st.ctx >= -EPS && st.ctx <= 1 + EPS, `INV-CTX ctx=${st.ctx}`)
  need(st.quota >= 0 && st.quota <= scn.quota && st.asks >= 0, `INV-QUOTA quota=${st.quota} asks=${st.asks}`)
  need(st.down.tool >= 0 && st.down.fast >= 0 && st.down.strong >= 0, 'INV-DOWN a machine has a negative outage')
  need(st.stats.actions <= st.t, `INV-BOUND ${st.stats.actions} actions in ${st.t} ticks`)
  const top = live.filter((o) => !o.isChild).length
  need(
    st.done || st.resolved + top + st.backlog.length + st.pending.length === st.total,
    `INV-COUNT resolved ${st.resolved} + open ${top} + backlog ${st.backlog.length} + arriving ${st.pending.length} != total ${st.total}`,
  )
  const x = st.stats
  need(
    st.done || x.completed + x.stopped + x.timeout + x.vanished === st.resolved,
    `INV-BOOKS ${x.completed + x.stopped + x.timeout + x.vanished} outcomes for ${st.resolved} resolved`,
  )
  need(near(x.tokensSpent, -st.acc.tokens), `INV-BOOKS tokens spent ${x.tokensSpent} != reward tokens ${st.acc.tokens}`)
  need(Object.values(st.acc).every(Number.isFinite), 'INV-BOOKS a reward component is not finite')
  need(
    st.acc.completed >= 0 &&
      st.acc.bounced <= 0 &&
      st.acc.timeout <= 0 &&
      st.acc.stopped <= 0 &&
      st.acc.tokens <= 0 &&
      st.acc.time <= 0 &&
      st.acc.invalid <= 0,
    'INV-BOOKS a reward component has the wrong sign',
  )
  const uids = new Set()
  for (const o of live.concat(st.backlog)) {
    need(!uids.has(o.uid), `INV-OBJ uid ${o.uid} appears twice`)
    uids.add(o.uid)
    objectProblems(st, o, need)
  }
  st.agents.forEach((a, i) => {
    const holder = live.find((o) => o.fl?.agent === i)
    need(
      a.busy === !!holder,
      `INV-AGENT agent ${i} busy=${a.busy} but ${holder ? 'an objective holds it' : 'no objective holds it'}`,
    )
  })
  for (const o of live) {
    const kids = live.filter((c) => c.parent === o.uid).length
    if (o.split) need(o.pending === kids, `INV-SPLIT uid ${o.uid} expects ${o.pending} sub-tasks, finds ${kids}`)
    if (o.isChild)
      need(
        live.some((p) => p.uid === o.parent),
        `INV-SPLIT sub-task ${o.uid} has no parent`,
      )
  }
  need(Object.keys(st.routines).length <= M.MAX_ROUTINES, 'INV-ROUTINE too many routines')
  need(
    st.bounces.every((b) => b.at > st.t || st.done),
    'INV-BOUNCE a bounce is overdue',
  )
  const g = legalActions(st)
  need(
    g.ops.length === OPS.length && g.targets.every((t) => t.length === SLOTS),
    'INV-LEGAL the legal list has the wrong shape',
  )
  OPS.forEach((op, i) => {
    if (op.target && g.ops[i] !== g.targets[i].some(Boolean))
      bad.push(`INV-LEGAL ${op.name}: operation says ${g.ops[i]} but its targets say ${g.targets[i].some(Boolean)}`)
  })
  need(
    !st.done || (live.length === 0 && st.backlog.length === 0),
    'INV-DONE the episode is over with objectives still open',
  )
  return bad
}

/** What the checks compare against, taken before the order. */
export function capture(st) {
  return {
    tokens: st.tokens,
    ctx: st.ctx,
    quota: st.quota,
    asks: st.asks,
    resolved: st.resolved,
    down: { ...st.down },
    skills: { ...st.skills },
    cache: { ...st.cache },
    routines: { ...st.routines },
    objs: st.objs.map((o) => (o ? structuredClone(o) : null)),
    agents: st.agents.map((a) => ({ ...a })),
    invalid: st.stats.invalid,
    completed: st.acc.completed,
    stopped: st.acc.stopped,
    t: st.t,
  }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const PRICED = {
  fast: 'fast',
  strong: 'strong',
  agent: 'agent',
  verify: 'verify',
  recover: 'recover',
  compact: 'compact',
  learn_skill: 'skill',
  decompose: 'decompose',
  cache_store: 'cacheStore',
  cache_reuse: 'cacheReuse',
  ask_person: 'ask',
}

/** A step by an instant machine: success moves the work forward by one unit; failure counts a failure and moves nothing. */
function instantStep(machine, st, o0, o1) {
  if (o1.h.cheapTried !== o0.h.cheapTried + 1) return [`${machine}: the attempt was not recorded`]
  if (st.lastResult === 1)
    return near(o1.progress, Math.min(o0.work, o0.progress + 1))
      ? []
      : [`${machine}: a successful step must add one unit of progress`]
  return o1.progress === o0.progress && o1.fails === o0.fails + 1
    ? []
    : [`${machine}: a failed step must add one failure and no progress`]
}

/** Postconditions per operation, after its effect and before the world moves. `o0`, `o1`: the target before and after. */
const POST = {
  wait: ({ p, st }) => (st.lastResult === 0 && st.resolved === p.resolved ? [] : ['waiting changes nothing']),
  tool: ({ st, o0, o1 }) => instantStep('tool', st, o0, o1),
  fast: ({ st, o0, o1 }) => instantStep('fast', st, o0, o1),
  strong: ({ st, o1 }) =>
    o1.fl?.op === 'strong' && o1.fl.until >= st.t + M.LATENCY.strong
      ? []
      : ['a strong call must be in flight and due after its latency'],
  agent: ({ st, o1, order }) =>
    o1.fl?.op === 'agent' && o1.fl.agent === order.agent && st.agents[order.agent].busy
      ? []
      : ['an agent order must occupy that agent'],
  verify: ({ st, o0, o1 }) =>
    o0.defect && st.lastResult === -1
      ? !o1.defect && !o1.verified && o1.progress === Math.max(0, o0.progress - 1)
        ? []
        : ['a check that finds a defect must clear it and reopen the work']
      : st.lastResult === 1 && o1.verified
        ? []
        : ['a check that passes must mark the result verified'],
  recover: ({ st }) =>
    st.lastResult === 1 && st.down.tool + st.down.fast + st.down.strong > 0
      ? ['a successful recovery must clear every outage']
      : [],
  compact: ({ p, st }) => (near(st.ctx, Math.max(0, p.ctx - 0.4)) ? [] : ['compaction must lower the context by 0.4']),
  finish: ({ p, st }) =>
    st.resolved === p.resolved + 1 && st.acc.completed > p.completed
      ? []
      : ['finishing must close one objective and score it'],
  stop: ({ p, st, o0 }) =>
    (o0.isChild ? st.resolved === p.resolved : st.resolved === p.resolved + 1) && st.acc.stopped <= p.stopped
      ? []
      : ['stopping must close one objective at a small cost'],
  learn_skill: ({ st, o0 }) => (st.skills[o0.cls] ? [] : ['the skill for this class must exist']),
  decompose: ({ st, o0, o1 }) =>
    st.lastResult === 1
      ? o1.split && o1.pending >= 1
        ? []
        : ['a successful split must leave sub-tasks']
      : o1.fails === o0.fails + 1
        ? []
        : ['a failed split must add a failure'],
  cache_store: ({ st, o0 }) => (st.cache[o0.key] ? [] : ['the result must be kept']),
  cache_reuse: ({ st, o1 }) =>
    st.lastResult === 1 && o1.progress !== o1.work ? ['a reuse that worked must finish the work'] : [],
  routine: ({ p, st, o0 }) =>
    !!p.routines[o0.cls] === !!st.routines[o0.cls] ? ['a routine order must toggle the routine for this class'] : [],
  ask_person: ({ p, st, o1 }) =>
    st.asks === p.asks - 1 && o1.fl?.op === 'ask' ? [] : ['asking the person must use a question and be in flight'],
}

const UNCHANGED_WHEN_REFUSED = [
  'tokens',
  'ctx',
  'quota',
  'asks',
  'resolved',
  'down',
  'skills',
  'cache',
  'routines',
  'objs',
  'agents',
]

/** Negative space: a refused order changes nothing but the penalty and the bookkeeping the controller sees. */
function refusedProblems(pre, st) {
  const bad = []
  const s = capture(st)
  for (const k of UNCHANGED_WHEN_REFUSED) if (!same(s[k], pre[k])) bad.push(`REFUSED ${k} changed on a refused order`)
  if (s.invalid !== pre.invalid + 1 || st.lastInvalid !== 1 || st.lastResult !== -1)
    bad.push('REFUSED the refusal was not reported')
  return bad
}

/** What an accepted order must have cost: nothing was bought without the tokens, and exactly the price was paid. */
function priceProblems(pre, op, order, st) {
  const bad = []
  const startsRoutine = op.name === 'routine' && !pre.routines[pre.objs[order.target].cls]
  const want = PRICED[op.name] ? M.priceOf(st, PRICED[op.name]) : startsRoutine ? M.PRICE.routine : 0
  if (want > 0 && pre.tokens < want - EPS) bad.push(`BUDGET ${op.name} costs ${want} with ${pre.tokens} tokens left`)
  if (!near(pre.tokens - st.tokens, want))
    bad.push(`BUDGET ${op.name}: tokens went from ${pre.tokens} to ${st.tokens}, expected a price of ${want}`)
  return bad
}

/** The order's effect, checked right after `applyOrder` and before `tick`. */
export function effectProblems(pre, order, ok, st) {
  if (!ok) return refusedProblems(pre, st)
  const op = OPS[order.op]
  const bad = priceProblems(pre, op, order, st)
  const o0 = op.target ? pre.objs[order.target] : null
  const o1 = op.target ? st.objs[order.target] : null
  if (op.target && !o0) return [...bad, `PRE ${op.name} was accepted on an empty slot ${order.target}`]
  if (op.target && !o1 && !['finish', 'stop'].includes(op.name)) return [...bad, `POST ${op.name} closed the objective`]
  for (const msg of POST[op.name]({ p: pre, st, o0, o1, order })) bad.push(`POST ${op.name}: ${msg}`)
  return bad
}

/** One step with every contract asserted. `where` goes into a violation so the counterexample can be replayed (scenario, seed, controller). */
export function checkedStep(st, order, where = {}) {
  // a transition's precondition: the state it is entered with must already satisfy every invariant (this catches corruption that happened between steps, which the step itself
  // might otherwise repair before the check at its end)
  const entry = invariantProblems(st)
  if (entry.length)
    throw new ContractViolation(
      entry.map((p) => `ENTRY ${p}`),
      { ...where, t: st.t, order: order && typeof order === 'object' ? { ...order } : order, accepted: null },
    )
  const pre = capture(st)
  const before = { ...st.acc }
  const { ok } = applyOrder(st, order)
  const bad = effectProblems(pre, order, ok, st)
  tick(st)
  bad.push(...invariantProblems(st))
  if (bad.length)
    throw new ContractViolation(bad, {
      ...where,
      t: st.t,
      order: order && typeof order === 'object' ? { ...order } : order,
      accepted: ok,
    })
  const comps = Object.fromEntries(Object.keys(st.acc).map((k) => [k, st.acc[k] - before[k]]))
  return { reward: Object.values(comps).reduce((a, b) => a + b, 0), comps, done: st.done }
}

/** A 53-bit fingerprint of a string (cyrb53): enough to compare two replays. */
export function fingerprint(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0')
}
export const episodeFingerprint = (trace) =>
  fingerprint(trace.map((x) => `${x.order.op},${x.order.target},${x.order.agent},${x.reward.toFixed(9)}`).join(';'))
