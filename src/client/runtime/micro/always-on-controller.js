// The runtime around the trained always-on policy. The policy only recommends; this is ordinary code that sits between its recommendation and the harness:
//   encode   a snapshot of named numbers becomes the fixed input vector (never trusting a value: NaN, missing, out of range all become safe numbers)
//   decide   the recurrent policy's twelve scores become a CHOICE, a RANKING of the legal operations, or NULL (stay quiet)
//   authorize an independent check that reads the operation, not the model's reasons: legal only, no finish without evidence, a ceiling on large-model calls
//            per window, and a watchdog on repeating something that is not working. Nothing the policy outputs can get around it, whatever its weights.
// Shadow mode (the default) never acts: it writes down what the controller would have done. A numbers-only log is kept, in the spirit of the decision records.
import { F2, FEATURES2, SHAPE2 } from './always-on.js'
import { A, ACTIONS, decode } from './game.js'
import { forwardRnn } from './net.js'

export const LIMITS = { llmCalls: 12, windowTicks: 240, stuckAfter: 6, quietBackoff: 4 }
const SIGNED = new Set([F2.lastResult, F2.verdict])

/** A snapshot of named numbers (see FEATURES2) as the fixed input vector. A missing, non-finite or out-of-range value never gets through. */
export function encode(snapshot) {
  const x = new Float64Array(FEATURES2.length)
  for (let i = 0; i < x.length; i++) {
    const v = Number(snapshot?.[FEATURES2[i]])
    x[i] = Number.isFinite(v) ? Math.max(SIGNED.has(i) ? -1 : 0, Math.min(1, v)) : 0
  }
  return x
}

/** A legal mask as an array of twelve booleans, from either an array or an object keyed by operation name. Anything not stated is not legal, except waiting. */
export function legalFrom(legal) {
  const m = ACTIONS.map((name, i) => (Array.isArray(legal) ? legal[i] === true : legal?.[name] === true))
  m[A.wait] = true
  return m
}

/**
 * @param {{ weights: ArrayLike<number> }} pack the trained weights (ALWAYS_ON_PACK, or any vector of the right length)
 * @param {{ mode?: 'shadow' | 'act', limits?: Partial<typeof LIMITS>, abstainBelow?: number, log?: number }} [o]
 */
export function createController(pack, { mode = 'shadow', limits = {}, abstainBelow = 0, log = 500 } = {}) {
  const lim = { ...LIMITS, ...limits }
  const h = new Float64Array(SHAPE2.hidden)
  const out = new Float64Array(SHAPE2.outputs)
  const state = { tick: 0, windowStart: 0, llmInWindow: 0, repeat: 0, last: -1, quiet: 0 }
  /** @type {{ tick: number, op: number, margin: number, forced: string, acted: boolean }[]} */
  const records = []
  const counts = { forced: 0, acted: 0, waits: 0 }

  /** The authority. Reads the operation and the snapshot's evidence, never the policy's scores. Returns the operation to run and why it was changed, if it was. */
  function authorize(op, snap, legal) {
    if (!legal[op]) return { op: A.wait, forced: 'illegal' }
    if (op === A.finish && snap[F2.hasTask] > 0.5 && snap[F2.verified] < 0.5)
      return { op: A.wait, forced: 'unverified' }
    if (op === A.call_llm && state.llmInWindow >= lim.llmCalls) return { op: A.wait, forced: 'budget' }
    if (op !== A.wait && op === state.last && state.repeat >= lim.stuckAfter && snap[F2.lastResult] <= 0)
      return { op: A.wait, forced: 'stuck' }
    return { op, forced: '' }
  }

  function note(op, margin, forced, acted) {
    if (op === A.wait) counts.waits++
    if (forced) counts.forced++
    if (acted) counts.acted++
    records.push({ tick: state.tick, op, margin: Number.isFinite(margin) ? margin : 0, forced, acted })
    if (records.length > log) records.shift()
  }

  return {
    mode,
    /** Forget the policy's short-term memory (a new session). Counters and the log stay. */
    reset() {
      h.fill(0)
      state.last = -1
      state.repeat = 0
    },
    /**
     * One decision. `legal` says what the harness could do right now. Returns the intent (the policy's recommendation) and the order (what the authority let through).
     * @param {Record<string, number>} snapshot
     * @param {boolean[] | Record<string, boolean>} legal
     */
    decide(snapshot, legal) {
      if (state.tick - state.windowStart >= lim.windowTicks) [state.windowStart, state.llmInWindow] = [state.tick, 0]
      const x = encode(snapshot)
      const mask = legalFrom(legal)
      forwardRnn(SHAPE2, pack.weights, x, h, out)
      const d = decode(out, mask, abstainBelow)
      const verdict = authorize(d.action, x, mask)
      const acting = mode === 'act'
      if (acting && verdict.op === A.call_llm) state.llmInWindow++
      state.repeat = verdict.op === state.last ? state.repeat + 1 : 0
      state.last = verdict.op
      state.quiet = verdict.op === A.wait ? state.quiet + 1 : 0
      note(verdict.op, d.margin, verdict.forced, acting && verdict.op !== A.wait)
      state.tick++
      return {
        intent: {
          type: d.type,
          op: ACTIONS[d.action],
          ranking: d.ranking.map((i) => ACTIONS[i]),
          priority: Number.isFinite(d.margin) ? d.margin : 0,
        },
        order: { op: ACTIONS[verdict.op], id: verdict.op, forced: verdict.forced, acting },
      }
    },
    /** How long the driver may sleep before it looks again: longer the more consecutive quiet decisions there have been. */
    pollFactor: () => Math.min(lim.quietBackoff, 1 + Math.floor(state.quiet / 8)),
    records: () => records.slice(),
    stats: () => ({ ticks: state.tick, ...counts }),
  }
}

/**
 * The 24/7 driver. Each step: look at the harness, decide, and (in act mode) have the harness do it. It sleeps `tickMs` between looks, up to
 * `quietBackoff` times longer while nothing has been going on, and `wake()` cuts the sleep short when the harness has an event.
 * @param {{ snapshot: () => Record<string, number>, legal: () => boolean[] | Record<string, boolean>, perform: (op: string) => unknown }} env
 */
export function createLoop(
  controller,
  env,
  { tickMs = 1000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {},
) {
  let running = false
  let wakeUp = null
  return {
    async step() {
      const r = controller.decide(env.snapshot(), env.legal())
      if (r.order.acting && r.order.op !== 'wait') await env.perform(r.order.op)
      return r
    },
    async start() {
      running = true
      while (running) {
        await this.step()
        await Promise.race([sleep(tickMs * controller.pollFactor()), new Promise((res) => (wakeUp = res))])
        wakeUp = null
      }
    },
    wake: () => wakeUp?.(),
    stop() {
      running = false
      wakeUp?.()
    },
  }
}
