// Decision records v2: what a note needs to carry for a controller to be trained and judged on real use (research/full-harness/TRAINING_AND_EVALUATION.md §2). Beside the
// vitals the note already has: how sure the decision model was of what it chose and of the runner-up, how many steps it chose among, an id for the chosen tool (a hash, not
// the name), the state store's epoch counters, and how fresh the chosen tool's latest result is. All numbers; a value the decision model did not give is left out, never written
// as zero. `det: 1` says the logging policy was deterministic (the decision model takes its best step above a threshold), so these records can say how a policy that differs
// would have done only where it agrees; true propensities would need deliberate exploration, which is not done and not proposed here.
import { hash } from './state-store.js'

export const RECORD_VERSION = 2

const finite = (x) => (Number.isFinite(x) ? x : undefined)

/** The v2 fields for one cycle's note. `d` is the decision the loop will act on, `first` the decision model's first answer, `store` this run's state store. */
export function recordFields(d, first, store) {
  const call = d.op === 'call' ? d.name : null
  const fr = call ? store.freshness(call) : null
  const fields = {
    rec: RECORD_VERSION,
    det: 1,
    tid: call ? hash(call) : 0,
    pTop: finite(first.pTop),
    pSecond: finite(first.pSecond),
    nOff: finite(first.nOffered),
    pStuck: finite(first.pStuck),
    pNeeds: finite(first.pNeeds),
    argsKnown: call ? (d.args && !d.missing?.length ? 1 : 0) : undefined,
    ...store.snapshot(),
  }
  if (fr)
    Object.assign(fields, {
      fAge: fr.age,
      fWrites: fr.writesSince,
      fClass: fr.classWritesSince,
      fCalls: fr.calls,
      fChanged: fr.changedRepeats,
      fOk: fr.ok ? 1 : 0,
      fSize: fr.size,
    })
  return fields
}
