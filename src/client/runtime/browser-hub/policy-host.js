// The policy host. Every judgement point asks decide(kind, state) and gets an answer; what stands behind the answer can change without touching the caller. Today the answer
// always comes from the hand-written rule for that kind (RULES): the learned network is only ever a SHADOW: it is run on the same state, its answer is written down beside what
// really happened, and it decides nothing. Promoting a kind to the learned policy would be a decision for the scoreboard (research/), not a switch in this file.
//
// KINDS is the manifest: what each judgement point reads and what it may answer. A new judgement point is a new entry here and a rule, not a new code path in the caller.
import { createRunner, decodeWeights, STEP_ACTIONS } from '../micro/unified-infer.js'
import { UNIFIED_PACK } from '../micro/unified-pack.js'
import { MAPPING_VERSION, noteExtras, STEP_SLOTS, stepState } from './policy-state.js'
import { cycleRow } from './traces.js'

const SAME_PLAN = 0.8 // a saved plan is reused only on a clear yes from the decision model
const STUCK_AT = 4 // the same step this many times in a row ends the loop with an answer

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

export function createPolicyHost({ traces, getSettings = () => ({}) }) {
  let runner = null
  const shadow = () => {
    runner ||= createRunner(decodeWeights(UNIFIED_PACK))
    return runner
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
    cycle(run, step, first, d) {
      if (!traces) return
      const row = cycleRow(run, step, first, d)
      if (getSettings().traces !== false) {
        try {
          const f = stepState(run, step)
          const r = shadow().step(f)
          f.forEach((v, i) => {
            row[`s${i}`] = v
          })
          Object.assign(row, { net: r.best, netMargin: r.margin, ver: VERSION, map: MAPPING_VERSION })
        } catch {}
      }
      try {
        Object.assign(row, noteExtras(run))
      } catch {} // the extras are only extras: the plain note is still kept
      // for the NEXT cycle's note: what the decision model thought of 'done' just now (null when it gave no usable number)
      run.modelDone = Number.isFinite(d.pDone) ? d.pDone : null
      traces.record('cycle', row)
    },
  }
}
