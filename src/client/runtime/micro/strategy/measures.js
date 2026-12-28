// What a benchmark reports for a finished episode: the measures, each defined in metrics.js. Pure functions of the episode's books (st.acc, st.stats).

const total = (st) => Object.values(st.acc).reduce((a, b) => a + b, 0)

/** The measures a benchmark reports for a finished episode. */
export function measures(st) {
  const x = st.stats
  const n = Math.max(1, st.total)
  return {
    score: total(st),
    verified: x.success / n,
    attempted: (x.success + x.unverified + x.wrong) / n,
    wrong: x.wrong / n,
    timeToSuccess: x.success ? x.timeToSuccess / x.success : 0,
    tokens: x.tokensSpent,
    actions: x.actions,
    efficiency: x.actions ? (x.success + x.unverified) / x.actions : 0,
    recovery: x.failedObjs ? x.recoveredObjs / x.failedObjs : 1,
    delegation: x.delegated ? x.delegatedOk / x.delegated : 1,
    unnecessary: (x.failedOps + x.invalid) / Math.max(1, x.actions),
    deadlines: x.inTime / n,
    invalid: x.invalid,
    verifiedShare: x.success + x.unverified + x.wrong ? x.success / (x.success + x.unverified + x.wrong) : 1,
    llmRoutine: x.llmRoutine,
    llmCalls: x.ops[2],
    jevCalls: x.ops[3],
    delegations: x.delegated,
    failRate: x.failedOps / Math.max(1, x.actions),
    invalidRate: x.invalid / Math.max(1, x.actions),
    tokensPerSuccess: x.success ? x.tokensSpent / x.success : x.tokensSpent,
    ctxUsed: x.ctxUsed,
    ctxPeak: x.ctxPeak,
    contextEfficiency: x.success / Math.max(0.1, x.ctxUsed),
    maxRetry: x.maxRetry,
    redelegated: x.redelegated,
    objectives: st.total,
    nSuccess: x.success,
    nUnverified: x.unverified,
    nWrong: x.wrong,
    nTimeout: x.timeout,
    nAbandonRight: x.abandonRight,
    nAbandonWrong: x.abandonWrong,
  }
}
