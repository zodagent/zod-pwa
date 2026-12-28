// The engineering contract, in code. TigerStyle: assert what must hold and what must never happen, at every state transition, and run the assertions over very many
// simulated episodes. Three layers:
//   invariantProblems   what is true of the whole state after every tick (bounded time and context, no overspent tokens, no orphaned delegation, books that balance)
//   effectProblems      what one operation did, looked at after its effect and before the world moves (preconditions and postconditions, per operation)
//   checkedStep         one step with both layers asserted; it throws a ContractViolation that carries the failing seed's state, so the counterexample replays
// The checks read the simulator's state and never change it. A violation is a bug in the simulator (or in the policy's order), not a score.

import { OPS, SLOTS } from './schema.js'
import { applyOrder, CTX, legalActions, priceOf, tick } from './sim.js'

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

// ---- what is true of the whole state, after every tick -----------------------------------------------------------------------------------------------

/** @returns {string[]} the invariants that do not hold (empty: all hold). Every message starts with the invariant's id. */
export function invariantProblems(st) {
  const bad = []
  const need = (ok, msg) => {
    if (!ok) bad.push(msg)
  }
  const { scn } = st
  need(st.t >= 0 && st.t <= scn.T + 1, `INV-TIME t=${st.t} outside [0, T+1=${scn.T + 1}]`) // +1: a skill's second tick may pass the end
  need(
    Number.isFinite(st.tokens) && st.tokens >= -scn.drain * (scn.T + 2) - EPS,
    `INV-TOKENS tokens=${st.tokens} below what drain explains`,
  )
  need(st.ctx >= -EPS && st.ctx <= 1 + EPS, `INV-CTX ctx=${st.ctx} outside [0, 1]`)
  need(st.stats.actions <= st.t, `INV-BOUND ${st.stats.actions} actions in ${st.t} ticks (every action costs a tick)`)
  const open = st.objs.filter(Boolean)
  need(
    st.resolved + open.length + st.arrivals.length === st.total,
    `INV-COUNT resolved ${st.resolved} + open ${open.length} + arriving ${st.arrivals.length} != total ${st.total}`,
  )
  const x = st.stats
  const settled = x.success + x.unverified + x.wrong + x.timeout + x.abandonRight + x.abandonWrong
  need(settled === st.resolved, `INV-BOOKS ${settled} outcomes recorded for ${st.resolved} resolved objectives`)
  need(Object.values(st.acc).every(Number.isFinite), 'INV-BOOKS a reward component is not finite')
  need(near(x.tokensSpent, -st.acc.tokens), `INV-BOOKS tokens spent ${x.tokensSpent} != reward tokens ${st.acc.tokens}`)
  st.objs.forEach((o, s) => {
    if (!o) return
    need(
      o.progress >= -EPS && o.progress <= o.work + EPS,
      `INV-OBJ slot ${s} progress ${o.progress} outside [0, ${o.work}]`,
    )
    need(o.clarity >= -EPS && o.clarity <= 1 + EPS, `INV-OBJ slot ${s} clarity ${o.clarity} outside [0, 1]`)
    need(o.prio >= 1 && o.prio <= 3, `INV-OBJ slot ${s} priority ${o.prio}`)
    need(Number.isInteger(o.failures) && o.failures >= 0, `INV-OBJ slot ${s} failures ${o.failures}`)
    need(o.dep < o.uid, `INV-DEP slot ${s} waits for objective ${o.dep}, which does not precede it (${o.uid})`)
    need(
      !o.verified || (o.progress >= o.work - EPS && (!o.defect || scn.verifierMiss > 0)),
      `INV-VERIFIED slot ${s} is verified but unfinished or defective`,
    )
    if (o.delegated >= 0) {
      const a = st.agents[o.delegated]
      need(
        !!a && (a.busy || a.ready) && a.target === s,
        `INV-DELEGATE slot ${s} is delegated to agent ${o.delegated}, which is not working on it`,
      )
    }
  })
  st.agents.forEach((a, i) => {
    need(!(a.busy && a.ready), `INV-AGENT agent ${i} is busy and has a result at once`)
    if (a.ready)
      need(
        a.target >= 0 && st.objs[a.target]?.delegated === i,
        `INV-DELEGATE agent ${i} holds a result for an objective that is not waiting for it (slot ${a.target})`,
      )
    if (a.busy && a.target >= 0)
      need(
        st.objs[a.target]?.delegated === i,
        `INV-DELEGATE agent ${i} works on slot ${a.target}, which is not delegated to it`,
      )
  })
  const g = legalActions(st)
  OPS.forEach((op, i) => {
    if (op.target && g.ops[i] !== g.targets[i].some(Boolean) && !(op.name === 'consolidate'))
      bad.push(`INV-LEGAL ${op.name}: operation says ${g.ops[i]} but its targets say ${g.targets[i].some(Boolean)}`)
  })
  need(
    g.ops.length === OPS.length && g.targets.every((t) => t.length === SLOTS),
    'INV-LEGAL the legal list has the wrong shape',
  )
  need(!st.done || open.length === 0, 'INV-DONE the episode is over with objectives still open')
  return bad
}

// ---- what one operation did ---------------------------------------------------------------------------------------------------------------------------

const objAt = (st, s) => st.objs[s] ?? null
const objSummary = (o) => (o ? { ...o } : null)

/** A copy of what the checks compare against, taken before the order. */
export function capture(st) {
  return {
    t: st.t,
    tokens: st.tokens,
    ctx: st.ctx,
    resolved: st.resolved,
    toolDown: st.toolDown,
    llmDown: st.llmDown,
    skills: { ...st.skills },
    notes: { ...st.notes },
    objs: st.objs.map(objSummary),
    agents: st.agents.map((a) => ({ ...a })),
    invalid: st.stats.invalid,
    delegated: st.stats.delegated,
  }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** Postconditions per operation: the effect looked at before the world moves. `o0` is the target objective before, `o1` after (null if it was closed). */
const POST = {
  explore: ({ o0, o1 }) => [
    ...(near(o1.clarity, Math.min(1, o0.clarity + 0.35))
      ? []
      : ['clarity did not rise by exactly 0.35 (to at most 1)']),
    ...(o1.explored === o0.explored + 1 ? [] : ['explored count did not rise by one']),
  ],
  execute: ({ st, o0, o1 }) =>
    st.lastResult === 1
      ? o1.progress > o0.progress - EPS || st.scn.toolLies > 0
        ? []
        : ['a successful step did not move the objective forward']
      : st.lastResult === -1 && o1.failures === o0.failures + 1 && o1.progress === o0.progress
        ? []
        : ['a failed step must add one failure and change no progress'],
  use_llm: ({ st, o0, o1 }) =>
    st.lastResult === 1
      ? o1.progress > o0.progress - EPS && o1.clarity >= Math.min(1, o0.clarity + 0.5) - EPS
        ? []
        : ['a successful large-model call did not advance the objective and clear it up']
      : o1.failures === o0.failures + 1
        ? []
        : ['a failed large-model call must add one failure'],
  use_jev: ({ o0, o1 }) =>
    o1.known && o1.clarity >= o0.clarity - EPS ? [] : ['the decision model must reveal the objective'],
  delegate: ({ p, st, o1 }) => {
    const a = st.agents.find((x) => x.busy && x.target === st.objs.indexOf(o1))
    return o1.delegated >= 0 && a && st.stats.delegated === p.delegated + 1
      ? []
      : ['a delegation must occupy an agent and be counted']
  },
  verify: ({ st, o0, o1 }) =>
    o0.defect
      ? (!o1.defect && !o1.verified && o1.failures === o0.failures + 1) ||
        (st.scn.verifierMiss > 0 && o1.verified && o1.defect)
        ? []
        : [
            'verifying a defective result must expose it, reopen the work and count a failure (unless the scenario makes the check miss)',
          ]
      : o1.verified
        ? []
        : ['verifying a sound result must mark it verified'],
  recover: ({ st, o0, o1 }) =>
    st.lastResult === 1
      ? st.toolDown === 0 && st.llmDown === 0 && o1.failures === 0
        ? []
        : ['a successful recovery must clear outages and failures']
      : o1.failures === o0.failures + 1
        ? []
        : ['a failed recovery must add one failure'],
  skill: ({ st, o0 }) => (st.skills[o0.kind] ? [] : ['the skill for this kind must now exist']),
  memory: ({ st, o0, o1 }) =>
    o0.progress >= o0.work
      ? st.notes[o0.kind]
        ? []
        : ['a note must be kept for a finished objective']
      : near(o1.clarity, Math.min(1, o0.clarity + 0.3))
        ? []
        : ['recalling a note must raise clarity by 0.3'],
  consolidate: ({ p, st }) =>
    st.agents.every((a) => !a.ready) && near(st.ctx, Math.max(0, p.ctx - 0.35))
      ? []
      : ['consolidation must collect every ready result and lower the context by 0.35'],
  wait: ({ p, st }) => (st.lastResult === 0 && st.resolved === p.resolved ? [] : ['waiting changes nothing']),
  finish: ({ p, st }) => (st.resolved === p.resolved + 1 ? [] : ['finishing must close exactly one objective']),
  abandon: ({ p, st }) => (st.resolved === p.resolved + 1 ? [] : ['abandoning must close exactly one objective']),
}

/**
 * The order's effect, checked right after `applyOrder` and before `tick`.
 * @param {ReturnType<typeof capture>} pre what the state was before the order
 * @param {{ op: number, target: number, agent: number }} order
 * @param {boolean} ok whether the simulator accepted the order
 */
export function effectProblems(pre, order, ok, st) {
  const op = OPS[order?.op]
  if (!ok) return refusedProblems(pre, st)
  const bad = []
  const price = priceOf(st, op.name)
  if (price > 0 && pre.tokens < price - EPS)
    bad.push(`BUDGET ${op.name} costs ${price} with only ${pre.tokens} tokens left`)
  if (!near(st.tokens, pre.tokens - price))
    bad.push(`BUDGET tokens ${pre.tokens} -> ${st.tokens} for a price of ${price}`)
  const wantCtx = op.name === 'consolidate' ? null : Math.min(1, pre.ctx + (CTX[op.name] ?? 0))
  if (wantCtx !== null && !near(st.ctx, wantCtx)) bad.push(`CTX context ${pre.ctx} -> ${st.ctx}, expected ${wantCtx}`)
  const o0 = op.target ? pre.objs[order.target] : null
  const o1 = op.target ? objAt(st, order.target) : null
  if (op.target && !o0) return [...bad, `PRE ${op.name} was accepted on an empty slot ${order.target}`]
  if (op.target && !o1 && op.name !== 'finish' && op.name !== 'abandon')
    return [...bad, `POST ${op.name} closed the objective`]
  for (const msg of POST[op.name]({ p: pre, st, o0, o1 })) bad.push(`POST ${op.name}: ${msg}`)
  return bad
}

/** Negative space: a refused order changes nothing but the penalty and the bookkeeping the policy sees (the world then moves one tick, as for a wait). */
function refusedProblems(pre, st) {
  const bad = []
  const s = capture(st)
  for (const k of ['tokens', 'ctx', 'resolved', 'toolDown', 'llmDown', 'skills', 'notes', 'objs', 'agents'])
    if (!same(s[k], pre[k])) bad.push(`REFUSED ${k} changed on a refused order`)
  if (s.invalid !== pre.invalid + 1 || st.lastInvalid !== 1 || st.lastResult !== -1)
    bad.push('REFUSED the refusal was not reported')
  return bad
}

/**
 * One step with every contract asserted. Same result as `step`.
 * @param {Record<string, unknown>} [where] what to put into a violation so the counterexample can be replayed (scenario, seed, controller)
 */
export function checkedStep(st, order, where = {}) {
  const pre = capture(st)
  const before = { ...st.acc }
  const { ok, extra } = applyOrder(st, order)
  const bad = effectProblems(pre, order, ok, st)
  tick(st, extra)
  bad.push(...invariantProblems(st))
  if (bad.length) throw new ContractViolation(bad, { ...where, t: st.t, order: { ...order }, accepted: ok })
  const comps = Object.fromEntries(Object.keys(st.acc).map((k) => [k, st.acc[k] - before[k]]))
  return { reward: Object.values(comps).reduce((a, b) => a + b, 0), comps, done: st.done }
}

// ---- reproducibility ----------------------------------------------------------------------------------------------------------------------------------

/** A 53-bit fingerprint of a string (cyrb53): enough to compare two replays, not a cryptographic hash. */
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

/** The fingerprint of an episode: every order and every reward, in order. Two runs with the same weights and the same seed must give the same one. */
export const episodeFingerprint = (trace) =>
  fingerprint(trace.map((x) => `${x.order.op},${x.order.target},${x.order.agent},${x.reward.toFixed(9)}`).join(';'))

// ---- what each operation promises (the table ENGINEERING_CONTRACT.md is written from; a test keeps it complete) -------------------------------------

/** For every operation: its precondition (as the harness lists it as legal), its postcondition (as `POST` asserts it), its price, and what happens when it fails. */
export const OPERATION_CONTRACT = {
  explore: {
    pre: 'the objective is open, unblocked, not fully clear, and the tokens cover the price',
    post: 'clarity +0.35 (cap 1), explored +1',
    cost: 'TOKENS.explore, context +0.05',
    failure: 'never fails; refused if illegal',
  },
  execute: {
    pre: 'open, unblocked, not delegated, not finished',
    post: 'success: progress +1 (cap work); failure: failures +1, progress unchanged',
    cost: 'no tokens, context +0.03',
    failure: "fails with the kind's tool chance (0 during an outage); a failure is a failure, not an error",
  },
  use_llm: {
    pre: 'open, unblocked, not delegated, not finished, the large model up, context < 0.95, tokens cover the price',
    post: 'success: progress +1 (+2 on multi-unit work), clarity +0.5; failure: failures +1',
    cost: 'TOKENS.use_llm x costScale, context +0.12',
    failure: "fails with the kind's large-model chance",
  },
  use_jev: {
    pre: 'open, unblocked, not yet examined, tokens cover the price',
    post: 'known = true, clarity +0.2',
    cost: 'TOKENS.use_jev x costScale, context +0.02',
    failure: 'never fails (a simulated decision model with exact kind and feasibility)',
  },
  delegate: {
    pre: 'open, unblocked, not delegated, not finished, an agent free, tokens cover the price',
    post: 'an agent is busy on this objective until t + ceil(work) + 1; the objective is delegated',
    cost: 'TOKENS.delegate, context +0.02',
    failure: "the agent's result is good with its reliability; a bad result is a failure on collection",
  },
  verify: {
    pre: 'open, unblocked, not delegated, finished, not yet verified, tokens cover the price',
    post: 'sound: verified; defective: defect exposed, progress -1, failures +1',
    cost: 'TOKENS.verify, context +0.02',
    failure: 'a defective result is caught here or it is a wrong finish later',
  },
  recover: {
    pre: 'open, not delegated, and an outage or a failure to clear, tokens cover the price',
    post: 'success (60%): outages cleared, failures 0; failure: failures +1',
    cost: 'TOKENS.recover',
    failure: 'may fail; the watchdog refuses the same failing order after 5 repeats',
  },
  skill: {
    pre: 'no skill for this kind yet, tokens cover the price',
    post: 'the skill exists; the operation takes a second tick',
    cost: 'TOKENS.skill, two ticks',
    failure: 'never fails',
  },
  memory: {
    pre: 'finished with no note for this kind, or open with a note to recall; tokens cover the price',
    post: 'finished: note kept; open: clarity +0.3',
    cost: 'TOKENS.memory, context +0.04',
    failure: 'never fails',
  },
  consolidate: {
    pre: 'a delegated result is waiting, or context above 0.4 and tokens cover the price',
    post: 'every waiting result is applied, context -0.35',
    cost: 'TOKENS.consolidate',
    failure: 'a bad delegated result becomes a failure on its objective',
  },
  wait: {
    pre: 'always',
    post: 'nothing changes but the clock',
    cost: 'no tokens and no context',
    failure: 'cannot fail',
  },
  finish: {
    pre: 'open, not delegated, finished',
    post: 'the objective is closed: verified and sound is a success, unverified is a partial credit, defective is a wrong finish',
    cost: 'no tokens and no context',
    failure: 'a wrong finish is penalised, not refused',
  },
  abandon: {
    pre: 'open (even if blocked or delegated)',
    post: 'the objective is closed: right for an impossible one, wrong otherwise',
    cost: 'no tokens and no context',
    failure: "needs the person's approval in the runtime",
  },
}
