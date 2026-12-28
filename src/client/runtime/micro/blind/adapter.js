// The blind controller's window onto the REAL Zod harness. It builds the sensory vector of protocol.js from what a real run exposes, and from nothing else: the harness's budget,
// its own record of model calls (kind and duration), the outcomes of the steps already taken in this run (the text of the history says "ok" or "failed"), and the clock. It does
// NOT read the decision model's estimate that the objective is done (`pDone`): that is a model's judgement, which the blind controller must not depend on, so progress is
// reported as unavailable. Every signal is labelled measured, derived, assumed or missing; a missing signal is 0 and its group flag is off. "Assumed" marks the machine-up
// inputs, for which the protocol has no availability flag (a gap this audit found: PRODUCTION_EQUIVALENCE.md).
import { netPolicy } from './controller.js'
import { featuresOf, OP, OPS } from './protocol.js'

export const BLIND_SHADOW_VERSION = 1
const MAX_CONSULTS = 3 // harness.js: the harness's own limit on asking the chat model
const HARNESS_CODE = { call: 0, answer: 1, ask: 2, plan: 3, defer: 4 }
/** What each real decision of the harness corresponds to in the controller's vocabulary (approximate: a tool call is `tool`, a chat-model turn is `strong`). */
export const ACTUAL_OP = { call: 'tool', answer: 'finish', ask: 'ask_person', plan: 'decompose', defer: 'strong' }

const clamp01 = (x) => Math.max(0, Math.min(1, x))
const num = (x, d = 0) => (Number.isFinite(Number(x)) ? Number(x) : d)
const outcomeOf = (gist) => (/-> ok:/.test(gist) ? 1 : /-> failed:/.test(gist) ? 0 : -1)

/** The steps of this run so far, as outcomes. */
function stepsOf(run) {
  return (run?.history ?? [])
    .slice(num(run?.before))
    .map((h) => outcomeOf(String(h?.gist ?? '')))
    .filter((x) => x >= 0)
}

/** @returns {{ snapshot: Record<string, number>, measured: string[], derived: string[], assumed: string[], missing: string[] }} */
export function senseFromRun(run, memo, now) {
  const lim = run?.budget?.limits ?? {}
  const times = Array.isArray(run?.st?.times) ? run.st.times : null
  const steps = stepsOf(run)
  const failed = steps.filter((x) => x === 0).length
  let consec = 0
  for (let i = steps.length - 1; i >= 0 && steps[i] === 0; i--) consec++
  const left = lim.seconds > 0 ? clamp01(1 - (now - memo.t0) / (lim.seconds * 1000)) : null
  const modelCalls = times ? times.filter((t) => t.kind === 'model').length : null
  /** name -> [value or null, how] */
  const have = {
    tokensLeft: [times && lim.calls > 0 ? clamp01(1 - times.length / lim.calls) : null, 'measured'], // calls, not tokens: the harness counts model calls
    timeLeft: [left, 'derived'],
    upTool: [1, 'assumed'],
    upFast: [1, 'assumed'],
    upStrong: [1, 'assumed'],
    failRate: [steps.length ? failed / steps.length : 0, 'derived'],
    consecFails: [Math.min(1, consec / 3), 'derived'],
    lastResult: [steps.length ? (steps.at(-1) === 0 ? -1 : 1) : 0, 'derived'],
    present0: [run?.objective ? 1 : null, 'measured'],
    slack0: [left, 'derived'],
    status0: [0, 'derived'],
    cheapTried0: [Math.min(1, steps.length / 3), 'derived'],
    cheapFail0: [Math.min(1, failed / 3), 'derived'],
    strongTried0: [modelCalls === null ? null : Math.min(1, modelCalls / 3), 'measured'],
  }
  const snapshot = {}
  const label = { measured: [], derived: [], assumed: [], missing: [] }
  for (const f of featuresOf('full')) {
    const [value, how] = have[f.name] ?? []
    const ok = Number.isFinite(value)
    snapshot[f.name] = ok ? value : 0 // never a made-up default: a signal the harness does not give is 0, and its group flag (haveValue, haveScale, haveProgress, havePrice) is 0
    label[ok ? how : 'missing'].push(f.name)
  }
  return { snapshot, ...label }
}

/** What the harness could do at all in the controller's vocabulary. The harness has no lister of legal actions, so this is an approximation, and it says so. */
export function legalFromRun(run) {
  const bound = new Set(['wait', 'tool', 'strong', 'finish', 'ask_person', 'decompose'])
  const ops = OPS.map((o) => {
    if (!bound.has(o.name)) return false // no production counterpart (PRODUCTION_EQUIVALENCE.md)
    if (o.name === 'strong') return num(run?.consults) < MAX_CONSULTS
    if (o.name === 'decompose') return !run?.planned && num(run?.depth) < 1
    if (o.name === 'tool') return Array.isArray(run?.tools) ? run.tools.length > 0 : true
    return true
  })
  return { ops, targets: OPS.map((o, i) => [!!(o.target && ops[i]), false, false]), agents: [false, false] }
}

/** The tap the policy host calls at every cycle, in shadow: a numbers-only record of what the controller would have ordered beside what the harness did. Never throws, never acts. */
export function createBlindTap({ weights, shape, now = Date.now }) {
  const policy = netPolicy(Float64Array.from(weights), shape)
  const runs = new WeakMap()
  let seq = 0
  return {
    observe(run, step, d) {
      try {
        if (!run || typeof run !== 'object' || !d) return null
        const t = now()
        const memo = runs.get(run) ?? { t0: t, id: ++seq, first: true }
        runs.set(run, memo)
        const sense = senseFromRun(run, memo, t)
        const obs = Float64Array.from(featuresOf('full'), (f) => sense.snapshot[f.name])
        const legal = legalFromRun(run)
        const order = policy(obs, legal, memo.first)
        memo.first = false
        const actual = ACTUAL_OP[d.op] ?? null
        return {
          v: BLIND_SHADOW_VERSION,
          run: memo.id,
          step: num(step),
          measured: sense.measured.length,
          derived: sense.derived.length,
          assumed: sense.assumed.length,
          missing: sense.missing.length,
          pOp: order.op,
          aOp: HARNESS_CODE[d.op] ?? -1,
          aMapped: actual ? OP[actual] : -1,
          agree: actual ? +(OPS[order.op].name === actual) : -1,
        }
      } catch {
        return null
      }
    },
  }
}
