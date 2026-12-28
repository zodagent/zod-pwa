// The shadow adapter: the strategic controller watching the REAL harness. At every cycle of the harness's agent loop it is given the same run the harness holds, builds an
// observation from what the harness really knows, says what it would order, and writes that beside what the harness really did and (one cycle later) what came of it. It
// never acts, never changes the run, and never throws.
//
// Honesty about the observation. The simulator's 40 inputs were designed first; the real harness measures some of them, can derive a few from text it already has, and does
// not have the rest. Each input is labelled one of three ways, per cycle, in the record:
//   measured  read straight from a harness field (the budget's call count, the decision model's estimate that the objective is done)
//   derived   computed from something the harness has that was not made for this (the history's text, the time since the first cycle)
//   missing   the harness has no such signal: the input is set to a neutral default and listed, so nobody mistakes it for a fact
// The legal-action list is also approximate: the harness has no lister, so the adapter says which of the controller's operations the harness could carry out at all.
// A record holds numbers only (the trace store keeps nothing else, by design).
import { STRATEGY_PACK } from './pack.js'
import { createStrategist } from './runtime.js'
import { FEATURE_NAMES, INPUTS, OP, OPS } from './schema.js'

export const SHADOW_VERSION = 1
const MAX_CONSULTS = 3 // the harness's own limit on asking the chat model (harness.js MAX_CONSULTS)
const HARNESS_CODE = { call: 0, answer: 1, ask: 2, plan: 3, defer: 4 } // the codes traces.js uses
/** What each thing the harness can do corresponds to in the controller's vocabulary (the mapping is approximate: a tool call is `execute`, asking the chat model is `use_llm`). */
export const ACTUAL_OP = { call: 'execute', answer: 'finish', ask: 'wait', plan: 'delegate', defer: 'use_llm' }

const clamp01 = (x) => Math.max(0, Math.min(1, x))
const num = (x, d = 0) => (Number.isFinite(Number(x)) ? Number(x) : d)
const NEUTRAL = { ctxUtil: 0.3, priority0: 0.5, clarity0: 0.5, hint0: 0.5, agentEst0: 0.5, agentEst1: 0.5 }

/** How the step turned out, from the gist the harness wrote: 1 ok, 0 failed, -1 cannot tell. */
const outcomeOf = (gist) => (/-> ok:/.test(gist) ? 1 : /-> failed:/.test(gist) ? 0 : -1)

/** How the steps of this run turned out, as far as the history's text says: outcomes in order, failures in a row at the end, the recent failure share. */
function outcomes(run) {
  const known = (run?.history ?? [])
    .slice(num(run?.before))
    .map((h) => outcomeOf(String(h?.gist ?? '')))
    .filter((x) => x >= 0)
  let consec = 0
  for (let i = known.length - 1; i >= 0 && known[i] === 0; i--) consec++
  const tail = known.slice(-10)
  return {
    any: known.length > 0,
    fails: known.filter((x) => x === 0).length,
    consec,
    lastBad: known.length > 0 && known.at(-1) === 0,
    recentFailShare: tail.length ? tail.filter((v) => v === 0).length / tail.length : 0,
  }
}

/** Every reading the harness can give for the current cycle: name -> [value or null, how it was got]. */
function readingsOf(run, d, memo, now) {
  const lim = run?.budget?.limits ?? {}
  const calls = Array.isArray(run?.st?.times) ? run.st.times.length : null
  const h = outcomes(run)
  const left = lim.seconds > 0 ? clamp01(1 - (now - memo.t0) / (lim.seconds * 1000)) : null
  return {
    calls,
    readings: {
      tokensLeft: [calls !== null && lim.calls > 0 ? clamp01(1 - calls / lim.calls) : null, 'measured'], // model calls, not tokens: the harness counts calls
      timeLeft: [left, 'derived'], // since the first cycle the adapter saw, not since the run began
      failRate: [h.recentFailShare, 'derived'],
      lastResult: [h.any ? (h.lastBad ? -1 : 1) : 0, 'derived'],
      consecFails: [Math.min(1, h.consec / 3), 'derived'],
      resolved: [0, 'derived'], // a single run is one objective, open
      progress0: [Number.isFinite(d?.pDone) ? clamp01(d.pDone) : null, 'measured'], // the decision model's own estimate that the objective is done
      urgency0: [left === null ? null : 1 - left, 'derived'],
      status0: [0, 'derived'],
      failures0: [Math.min(1, h.fails / 3), 'derived'],
    },
  }
}

/**
 * The observation for the harness's current cycle, with each input labelled: measured, derived, or missing (a neutral stand-in, listed).
 * @param {any} run the harness's run (see harness.js converseDecided)
 * @param {any} d the decision model's decision for this cycle ({ op, pDone? })
 * @param {{ t0: number }} memo what the adapter remembers about this run
 */
export function harnessView(run, d, memo, now) {
  const { readings, calls } = readingsOf(run, d, memo, now)
  const snapshot = {}
  const label = { measured: [], derived: [], missing: [] }
  for (const name of FEATURE_NAMES) {
    const [value, how] = readings[name] ?? []
    const has = Number.isFinite(value)
    snapshot[name] = has ? value : name in NEUTRAL ? NEUTRAL[name] : +(name === 'llmUp')
    label[has ? how : 'missing'].push(name)
  }
  return { snapshot, ...label, calls }
}

/** What the harness could do at all, in the controller's terms: an approximation, since the harness has no lister of legal actions. */
export function harnessLegal(run) {
  const ops = OPS.map((o) => {
    if (o.name === 'execute') return Array.isArray(run?.tools) ? run.tools.length > 0 : true
    if (o.name === 'use_llm') return num(run?.consults) < MAX_CONSULTS
    if (o.name === 'use_jev') return !!run?.decider
    if (o.name === 'delegate') return !run?.planned && num(run?.depth) < 1
    return o.name === 'finish' || o.name === 'wait' || o.name === 'abandon'
  })
  return {
    ops,
    targets: OPS.map((o, i) => [!!(o.target && ops[i]), false, false]),
    agents: [ops[OP.delegate], false],
  }
}

const mask = (names) => {
  let lo = 0
  let hi = 0
  names.forEach((n) => {
    const i = FEATURE_NAMES.indexOf(n)
    if (i < 0) return
    if (i < 30) lo += 2 ** i
    else hi += 2 ** (i - 30)
  })
  return [lo, hi]
}

/**
 * The tap the policy host calls at every cycle. `observe` returns one numbers-only record, or null (and never throws).
 * @param {{ pack?: { weights: ArrayLike<number>, shape: any }, now?: () => number, clock?: () => number }} [o]
 */
export function createShadowTap({
  pack = STRATEGY_PACK,
  now = Date.now,
  clock = () => globalThis.performance?.now?.() ?? 0,
} = {}) {
  const strategist = createStrategist(pack, { mode: 'shadow' })
  const runs = new WeakMap()
  let sequence = 0
  return {
    strategist,
    observe(run, step, d) {
      try {
        if (!run || typeof run !== 'object' || !d) return null
        const t = now()
        const memo = runs.get(run) ?? { t0: t, prev: null, id: ++sequence }
        runs.set(run, memo)
        const view = harnessView(run, d, memo, t)
        const legal = harnessLegal(run)
        const t0 = clock()
        const out = strategist.decide({ snapshot: view.snapshot }, legal)
        const ms = clock() - t0
        const actual = ACTUAL_OP[d.op] ?? null
        strategist.observeActual(actual)
        const row = recordOf({ run, step, d, memo, view, legal, out, ms, actual, t })
        const histLen = (run.history ?? []).length
        memo.prev = { calls: num(view.calls), t, ok: () => outcomeAt(run, histLen) }
        return row
      } catch {
        return null
      }
    },
    agreement: () => strategist.agreement(),
    stats: () => strategist.stats(),
  }
}

/** How the step that began at history position `at` turned out: 1 ok, 0 failed, -1 cannot tell. */
function outcomeAt(run, at) {
  const h = (run.history ?? [])[at]
  if (h) return outcomeOf(String(h.gist ?? ''))
  return run.last && typeof run.last.ok === 'boolean' ? +run.last.ok : -1
}

const REFUSALS = ['', 'schema', 'illegal', 'permission', 'budget', 'rate', 'evidence', 'stuck']

/** The numbers-only record of one cycle. */
function recordOf({ run, step, d, memo, view, legal, out, ms, actual, t }) {
  const row = {
    v: SHADOW_VERSION,
    run: memo.id,
    step: num(step),
    depth: num(run.depth),
    measured: view.measured.length,
    derived: view.derived.length,
    missing: view.missing.length,
    legalApprox: 1,
    legalOps: legal.ops.reduce((s, v, i) => s + (v ? 2 ** i : 0), 0),
    pOp: out.order.op,
    pTarget: out.order.target,
    pAgent: out.order.agent,
    verdict: out.verdict.ok ? 0 : out.verdict.hold ? 2 : 1,
    refusal: REFUSALS.indexOf(out.verdict.refusal?.code ?? ''),
    aOp: HARNESS_CODE[d.op] ?? -1,
    aMapped: actual ? OP[actual] : -1,
    agree: actual ? +(OPS[out.order.op].name === actual) : -1,
    ms,
    prevOk: memo.prev ? memo.prev.ok() : -1,
    prevCalls: memo.prev ? num(view.calls) - memo.prev.calls : 0,
    prevWallMs: memo.prev ? t - memo.prev.t : 0,
  }
  ;[row.measuredLo, row.measuredHi] = mask(view.measured)
  ;[row.derivedLo, row.derivedHi] = mask(view.derived)
  for (let i = 0; i < INPUTS; i++) row[`o${i}`] = view.snapshot[FEATURE_NAMES[i]]
  return row
}
