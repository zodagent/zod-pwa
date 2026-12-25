// Reading decision records v2 (browser-hub/records.js): is there enough in the notes to train and judge a controller, and what does the decision model's own confidence say?
//   coverage     how many cycle notes carry v2 fields, and how many have each field (a missing field is not a zero)
//   calibration  the decision model's confidence in the step it chose (pTop) against whether the NEXT cycle shows that step worked, by confidence band
//   repeats      for calls to a tool that had already run in the run: how often the earlier result had changed between repeats, and whether the arguments were already read
//   limits       what the records still cannot say (written out, so a reader cannot take silence for evidence)
const BANDS = [0.35, 0.5, 0.65, 0.8, 0.9, 1.01]
const share = (n, of) => (of ? n / of : 0)
const nextOf = (cycles, r) => cycles.find((c) => c.t > r.t && c.step === r.step + 1 && c.t - r.t < 300000)

/** @param {any[]} rows the notes (traces/rows.json) */
export function recordReport(rows) {
  const cycles = rows.filter((r) => r.k === 'cycle').sort((a, b) => a.t - b.t)
  const v2 = cycles.filter((r) => r.rec === 2)
  if (!v2.length) return { cycles: cycles.length, v2: 0 }
  const has = (f) => v2.filter((r) => Number.isFinite(r[f])).length
  const calls = v2.filter((r) => r.op === 0)
  const bands = BANDS.map((hi, i) => {
    const lo = i ? BANDS[i - 1] : 0
    const inBand = calls.filter((r) => Number.isFinite(r.pTop) && r.pTop >= lo && r.pTop < hi)
    const known = inBand.map((r) => nextOf(cycles, r)).filter(Boolean)
    return {
      from: lo,
      to: Math.min(hi, 1),
      calls: inBand.length,
      next: known.length,
      worked: known.filter((c) => c.lastOk === 1).length,
    }
  })
  const repeats = calls.filter((r) => r.fCalls >= 1)
  return {
    cycles: cycles.length,
    v2: v2.length,
    coverage: Object.fromEntries(
      ['pTop', 'pSecond', 'nOff', 'pStuck', 'pNeeds', 'tid', 'fAge'].map((f) => [f, share(has(f), v2.length)]),
    ),
    deterministicLogging: share(v2.filter((r) => r.det === 1).length, v2.length),
    calibration: bands,
    repeats: {
      n: repeats.length,
      share: share(repeats.length, calls.length),
      changedBefore: share(repeats.filter((r) => r.fChanged > 0).length, repeats.length),
      writesSince: share(repeats.filter((r) => r.fWrites > 0).length, repeats.length),
      argsKnown: share(repeats.filter((r) => r.argsKnown === 1).length, repeats.length),
    },
    limits: [
      'the logging policy is deterministic (det): another policy can be judged only where it agrees with the one that ran',
      'no authority verdict, approval or denial is recorded yet',
      "success is the next step's own ok flag, not evidence that the objective was met",
      'no record says what the person wanted or thought; there are no preference labels',
    ],
  }
}
