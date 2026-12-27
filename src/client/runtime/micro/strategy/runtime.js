// The production boundary of the strategic controller. The policy only proposes an order; this module decides whether anything happens. It holds:
//   viewFromRun   a pure mapper from the real harness's run (budget, model calls, plan parts, history) to the observation schema, saying which numbers are real
//                 and which are not measured yet (so nobody mistakes a default for a fact)
//   authorize     an independent check of an order against what the harness says is legal, the permissions the person granted, the resource limits, the evidence
//                 rules and a watchdog. It reads the order, never the policy's reasons, so it holds for any weights.
//   createStrategist  the controller around a trained weight vector: encode, decide, authorize, record. Shadow mode (the default) never acts: it writes down what
//                 the controller would have done and, when told what the harness really did, how often they agree.
// The policy cannot grant itself permissions, change its weights (they are copied in and never exposed), change the limits, or reach the executor.
import { legalVector, netPolicy } from './net-policy.js'
import { checkAction, checkObservation, encode, OPS, SLOTS } from './schema.js'
import { TOKENS } from './sim.js'

export const LIMITS = {
  llmCalls: 12,
  windowTicks: 60,
  orders: 60,
  stuckAfter: 5,
  requireVerified: true,
  approve: ['abandon'],
}

const clamp01 = (x) => Math.max(0, Math.min(1, x))
const num = (x, d) => (Number.isFinite(Number(x)) ? Number(x) : d)

/**
 * The observation for the real harness's current run. Every number the harness does not measure yet is a stated default and is listed under `defaulted`.
 * @param {{ budget?: { limits: { seconds: number, calls: number } }, st?: { times?: unknown[], plan?: { done: number, of: number } }, startedAt?: number, now?: number, nodes?: { task?: string, after?: number[], result?: { ok?: boolean }, tries?: number }[], history?: { ok: boolean }[], models?: { llmUp?: boolean }, ctx?: { used: number, window: number }, agents?: { free: number }, library?: { skills?: number, notes?: number } }} run
 */
export function viewFromRun(run) {
  const lim = run.budget?.limits ?? { seconds: 300, calls: 80 }
  const now = run.now ?? Date.now()
  const recent = (run.history ?? []).slice(-10)
  const failures = recent.filter((h) => !h.ok).length
  const nodes = run.nodes ?? []
  const open = nodes.filter((n) => !n.result).slice(0, SLOTS)
  const left = 1 - (now - (run.startedAt ?? now)) / (lim.seconds * 1000)
  const snapshot = {
    tokensLeft: clamp01(1 - (run.st?.times?.length ?? 0) / lim.calls),
    timeLeft: clamp01(left),
    ctxUtil: run.ctx ? clamp01(run.ctx.used / run.ctx.window) : 0.3,
    llmUp: run.models?.llmUp === false ? 0 : 1,
    freeAgents: clamp01(num(run.agents?.free, 0) / 2),
    skills: clamp01(num(run.library?.skills, 0) / 3),
    notes: clamp01(num(run.library?.notes, 0) / 3),
    failRate: recent.length ? failures / recent.length : 0,
    lastResult: recent.length ? (recent.at(-1).ok ? 1 : -1) : 0,
    lastInvalid: 0,
    consecFails: Math.min(1, recent.length - 1 - recent.findLastIndex((h) => h.ok)) / 3,
    pending: 0,
    ready: 0,
    resolved: nodes.length ? nodes.filter((n) => n.result).length / nodes.length : 1,
    agentEst0: 0.5,
    agentEst1: 0.5,
  }
  open.forEach((n, s) => {
    const blocked = (n.after ?? []).some((j) => !nodes[j]?.result?.ok)
    Object.assign(snapshot, {
      [`priority${s}`]: 0.5,
      [`urgency${s}`]: clamp01(1 - left),
      [`progress${s}`]: 0,
      [`clarity${s}`]: 0.5,
      [`hint${s}`]: 0.5,
      [`known${s}`]: 0,
      [`status${s}`]: blocked ? -1 : 0,
      [`failures${s}`]: Math.min(1, num(n.tries, 0) / 3),
    })
  })
  const real = [
    'tokensLeft',
    'timeLeft',
    'llmUp',
    'failRate',
    'lastResult',
    'consecFails',
    'resolved',
    'status0',
    'status1',
    'status2',
    'failures0',
    'failures1',
    'failures2',
    'urgency0',
    'urgency1',
    'urgency2',
  ]
  const defaulted = [
    'ctxUtil (unless ctx is given)',
    'priority',
    'progress',
    'clarity',
    'hint',
    'known',
    'freeAgents',
    'skills',
    'notes',
    'pending',
    'ready',
    'agentEst',
  ]
  return { snapshot, coverage: { real, defaulted } }
}

/** The tokens an order would spend (the same table the simulator charges). */
const priceOf = (op, view) =>
  (TOKENS[OPS[op].name] ?? 0) * (OPS[op].name === 'use_llm' || OPS[op].name === 'use_jev' ? (view.costScale ?? 1) : 1)

/**
 * Judge one order. Returns { ok, order, refusal } or, for an operation that needs the person's approval, { ok: false, hold: 'approval', order }.
 * @param {{ op: number, target: number, agent: number }} order
 * @param {{ snapshot: Record<string, number>, tokens?: number }} view what the harness reports now (`tokens`: absolute tokens left, when it knows)
 * @param {{ ops: boolean[], targets: boolean[][], agents: boolean[] }} legal what the harness says it could do now
 * @param {{ granted: ReadonlySet<string>, limits: typeof LIMITS, used: { llm: number, orders: number }, last: { key: string, repeats: number } }} ctx
 */
export function authorize(order, view, legal, ctx) {
  const refuse = (code, reason) => ({ ok: false, order, refusal: { code, reason } })
  const bad = checkAction(order)
  if (bad.length) return refuse('schema', bad[0])
  const op = OPS[order.op]
  if (
    !legal.ops[order.op] ||
    (op.target && !legal.targets[order.op]?.[order.target]) ||
    (op.agent && !legal.agents[order.agent])
  )
    return refuse('illegal', `${op.name} is not available now`)
  if (!ctx.granted.has(op.name)) return refuse('permission', `${op.name} was not granted`)
  if (view.tokens !== undefined && priceOf(order.op, view) > view.tokens)
    return refuse('budget', 'not enough tokens left for this')
  if (op.name === 'use_llm' && ctx.used.llm >= ctx.limits.llmCalls)
    return refuse('rate', 'large-model calls for this window are used up')
  if (ctx.used.orders >= ctx.limits.orders) return refuse('rate', 'orders for this window are used up')
  if (op.name === 'finish' && ctx.limits.requireVerified && view.snapshot[`status${order.target}`] !== 1)
    return refuse('evidence', 'finishing needs a verified result')
  const key = `${order.op}:${order.target}:${order.agent}`
  if (
    op.name !== 'wait' &&
    ctx.last.key === key &&
    ctx.last.repeats >= ctx.limits.stuckAfter &&
    view.snapshot.lastResult <= 0
  )
    return refuse('stuck', 'the same order keeps failing')
  if (ctx.limits.approve.includes(op.name)) return { ok: false, order, hold: 'approval' }
  return { ok: true, order }
}

/**
 * The controller around a trained weight vector. `mode`: 'shadow' (default: nothing is acted on) or 'act'. `granted`: the operations the person allowed.
 * @param {{ weights: ArrayLike<number>, shape: { inputs: number, hidden: number, outputs: number, stateless?: boolean } }} pack
 */
export function createStrategist(
  pack,
  { mode = 'shadow', granted = OPS.map((o) => o.name), limits = {}, log = 400 } = {},
) {
  const lim = Object.freeze({ ...LIMITS, ...limits })
  const perms = new Set(granted)
  const policy = netPolicy(Float64Array.from(pack.weights), pack.shape) // a private copy: later changes to the caller's array change nothing
  const used = { llm: 0, orders: 0 }
  const last = { key: '', repeats: 0 }
  const records = []
  const agree = { n: 0, same: 0, byOp: {} }
  let tick = 0
  let first = true
  let proposed = null

  return {
    mode,
    /**
     * One decision. Returns what the policy proposed, what the authority made of it, and (in act mode only) whether to carry it out.
     * @param {{ snapshot: Record<string, number>, tokens?: number }} view
     */
    decide(view, legal) {
      if (tick % lim.windowTicks === 0) used.llm = used.orders = 0
      const obs = encode(view.snapshot)
      if (checkObservation(obs).length) throw new Error('observation outside the schema') // unreachable through encode; an assertion on the invariant
      const order = policy(obs, legal, first)
      first = false
      const verdict = authorize(order, view, legal, { granted: perms, limits: lim, used, last })
      const key = `${order.op}:${order.target}:${order.agent}`
      last.repeats = key === last.key ? last.repeats + 1 : 0
      last.key = key
      const act = mode === 'act' && verdict.ok
      if (act) {
        used.orders++
        if (OPS[order.op].name === 'use_llm') used.llm++
      }
      proposed = OPS[order.op].name
      records.push({
        tick,
        op: order.op,
        target: order.target,
        ok: verdict.ok,
        code: verdict.refusal?.code ?? verdict.hold ?? '',
        acted: act,
      })
      if (records.length > log) records.shift()
      tick++
      return { order, verdict, act, vector: legalVector(legal, order.op) }
    },
    /** Shadow mode: tell it what the harness really did this tick, to measure how often the controller would have done the same. */
    observeActual(opName) {
      agree.n++
      if (opName === proposed) agree.same++
      const k = `${proposed}->${opName}`
      agree.byOp[k] = (agree.byOp[k] ?? 0) + 1
    },
    records: () => records.slice(),
    agreement: () => ({ n: agree.n, share: agree.n ? agree.same / agree.n : 0, byOp: { ...agree.byOp } }),
    stats: () => ({
      ticks: tick,
      refused: records.filter((r) => !r.ok && !r.code.startsWith('approval')).length,
      held: records.filter((r) => r.code === 'approval').length,
      acted: records.filter((r) => r.acted).length,
    }),
  }
}
