// The policy host. Every judgement point asks decide(kind, state) and gets an answer; what stands behind the answer can change without touching the caller. Today the answer
// comes from the hand-written rule for that kind (RULES). The learned network is a SHADOW: it is run on the same state and its answer is written down beside what
// really happened. Only when the person turns on "Let the model run the agent" (setting modelInCharge) does it act, and then only to end a run (see cycle). Promoting a kind to the learned policy would be a decision for the scoreboard (research/), not a switch in this file.
//
// KINDS is the manifest: what each judgement point reads and what it may answer. A new judgement point is a new entry here and a rule, not a new code path in the caller.
import { createRunner, decodeWeights, STEP_ACTIONS } from '../micro/unified-infer.js'
import { UNIFIED_PACK } from '../micro/unified-pack.js'
import { MAPPING_VERSION, noteExtras, STEP_SLOTS, stepState } from './policy-state.js'
import { cycleRow } from './traces.js'

const SAME_PLAN = 0.8 // a saved plan is reused only on a clear yes from the decision model
const STUCK_AT = 4 // the same step this many times in a row ends the loop with an answer
const TAKE_OVER_MARGIN = 0.25 // in charge: the network ends a run only when its choice leads the next one by this much (not tuned on real runs: see research/)
const ENDS = new Set(['finish', 'stop']) // step answers the harness can act on today: end the run (an answer now) or defer (consult the chat model for this step); the rest have no control to attach to and are only noted

export const KINDS = {
  stuck: { slots: ['sameInARow'], answers: ['go on', 'answer now'] },
  planReuse: { slots: ['sameJob'], answers: ['plan afresh', 'reuse the saved plan'] },
  step: { slots: STEP_SLOTS, answers: STEP_ACTIONS },
}

/** The rule that is in charge for each kind: what the code did before the host existed. */
const RULES = {
  stuck: (s) => (s.same >= STUCK_AT ? 1 : 0),
  planReuse: (s) => (s.p >= SAME_PLAN ? 1 : 0),
}

/** The shadow: a number that says which weights it was (so a note can be replayed against the same ones). */
const VERSION = Number.parseInt(UNIFIED_PACK.v.slice(0, 8), 16)

/** In charge: a call the network would end becomes an answer now (the exit the stuck rule uses); one it is unsure of goes to the chat model. Permissions, the gate and the budget are not touched. */
function takeOver(d, r, mayEnd) {
  if (d.op !== 'call' || r.margin < TAKE_OVER_MARGIN) return null
  const act = STEP_ACTIONS[r.best]
  if (mayEnd && ENDS.has(act))
    return {
      ctl: 1,
      out: { op: 'answer', why: `the model ended the run (${act})`, brief: 'Say what was done and what is left.' },
    }
  if (act === 'defer')
    return { ctl: 2, out: { op: 'defer', why: 'the model was not sure of this step', candidates: [] } }
  return null
}

/** The row the chat shows for the local network: its choice and its margin, and whether it only watched or acted. `ms` is how long it took to answer. */
function localLine(r, took, ms) {
  const act = took
    ? took.ctl === 1
      ? 'took over: ended the run'
      : 'took over: handed this step to the chat model'
    : 'watching: the decision model decides'
  return `Local model: ${STEP_ACTIONS[r.best]} | margin ${r.margin.toFixed(2)} | ${act} | ${ms.toFixed(1)} ms`
}

export function createPolicyHost({ traces, getSettings = () => ({}) }) {
  let runner = null
  const shadow = () => {
    runner ||= createRunner(decodeWeights(UNIFIED_PACK))
    return runner
  }
  /** The network looks at the same state: its choice goes into the note and, when it is in charge, into the chat; the decision to use (d, or the network's takeover). Never throws. */
  function glance(run, step, d, row, charge, say) {
    try {
      const f = stepState(run, step)
      const t0 = performance.now()
      const r = shadow().step(f)
      const ms = performance.now() - t0
      f.forEach((v, i) => {
        row[`s${i}`] = v
      })
      Object.assign(row, { net: r.best, netMargin: r.margin, ver: VERSION, map: MAPPING_VERSION })
      const t = charge ? takeOver(d, r, getSettings().modelCanEnd === true) : null
      if (charge) say?.(localLine(r, t, ms), ms) // the person sees the local model at work, in its own style
      if (!t) return d
      row.ctl = t.ctl
      return t.out
    } catch {
      return d
    }
  }
  return {
    kinds: KINDS,
    /** The answer that is in charge for this kind. Always the rule. */
    decide(kind, state) {
      const rule = RULES[kind]
      if (!rule) throw new Error(`no rule in charge of "${kind}"`)
      return rule(state)
    },
    /**
     * Notes the agent loop's cycle (what was known, what the decision model decided) and, beside it, what the network would have chosen from the same state. The network cannot
     * change the run: any failure in it is swallowed.
     */
    cycle(run, step, first, d, say) {
      const charge = getSettings().modelInCharge === true
      const row = traces ? cycleRow(run, step, first, d) : {}
      const out = getSettings().traces !== false || charge ? glance(run, step, d, row, charge, say) : d
      if (!traces) return out
      try {
        Object.assign(row, noteExtras(run))
      } catch {} // the extras are only extras: the plain note is still kept
      // for the NEXT cycle's note: what the decision model thought of 'done' just now (null when it gave no usable number)
      run.modelDone = Number.isFinite(d.pDone) ? d.pDone : null
      traces.record('cycle', row)
      return out
    },
  }
}
