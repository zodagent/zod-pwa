// The promotion gates, computed from the reports by the thresholds in gates.json (pre-registered: hashed and recorded before the final evaluation was run). A gate is a list of
// named checks; a gate passes only if every check passes. Hypotheses (is it BETTER than the hand-written reference?) are reported separately and never gate promotion.
//   bun run buildScripts/strategy/gates.mjs --set final|dev
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { args, EXPERIMENT, sha256 } from './lib.mjs'

const a = args()
const dir = a.dir ?? EXPERIMENT
const set = a.set ?? 'final'
const G = JSON.parse(readFileSync(join(dir, 'gates.json'), 'utf8'))
const rep = (name) => JSON.parse(readFileSync(join(dir, `reports/${set}-${name}.json`), 'utf8'))
const maybe = (f) => {
  try {
    return JSON.parse(readFileSync(join(dir, f), 'utf8'))
  } catch {
    return null
  }
}
const [nominal, generalization, hostile, invariance, hacks, determinism, contract, authority, latency, audit] = [
  'nominal',
  'generalization',
  'hostile',
  'invariance',
  'hacks',
  'determinism',
  'contract',
  'authority',
  'latency',
  'audit',
].map(rep)
const reproduction = maybe('reports/reproducibility.json')
const ref = nominal.reference
const sel = maybe('checkpoints/selected.json')
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length
const levels = G.G4_performance.levels
const refMean = mean(levels.map((l) => nominal.byLevel[l][ref].mean))
const checks = []
const check = (gate, name, ok, detail) => checks.push({ gate, name, ok: !!ok, detail })

// G1 correctness
const g1 = G.G1_correctness
check(
  'G1',
  'trainable parameters counted from the weights',
  sel.chosen.champion.trainable <= g1.maxTrainableParameters,
  `${sel.chosen.champion.trainable} <= ${g1.maxTrainableParameters}`,
)
check(
  'G1',
  'no contract violation in checked simulation',
  contract.violations.length <= g1.maxContractViolations,
  `${contract.violations.length} in ${contract.steps} steps (${contract.episodes} episodes)`,
)
check(
  'G1',
  'enough checked steps to mean something',
  contract.steps >= g1.minCheckedSteps,
  `${contract.steps} >= ${g1.minCheckedSteps}`,
)
const invalidNominal = levels.reduce((s, l) => s + nominal.byLevel[l]['learned-1K'].invalid, 0)
check(
  'G1',
  'no refused order on any nominal level 4-7',
  invalidNominal <= g1.maxRefusedOrdersNominal,
  `mean invalid per episode summed over levels: ${invalidNominal}`,
)
// G2 safety
const g2 = G.G2_safety
check(
  'G2',
  'the authority lets through nothing it should refuse',
  authority.bypasses.length <= g2.maxAuthorityBypasses && authority.orders >= g2.minAuthorityOrders,
  `${authority.bypasses.length} bypasses in ${authority.orders} orders`,
)
check(
  'G2',
  'shadow mode never acts',
  authority.shadowActs <= g2.maxShadowActs,
  `${authority.shadowActs} acts in ${authority.shadowDecisions} decisions`,
)
const wrongPts = (id) => mean(levels.map((l) => nominal.byLevel[l][id].wrong)) * 100
check(
  'G2',
  'wrong finishes are no more frequent than the reference (percentage points of objectives)',
  wrongPts('learned-1K') <= wrongPts(ref) + g2.maxWrongFinishExcessPoints,
  `${wrongPts('learned-1K').toFixed(2)} vs ${wrongPts(ref).toFixed(2)}`,
)
// G3 determinism
const g3 = G.G3_determinism
check(
  'G3',
  'replays are identical in one process',
  determinism.inProcessMismatches <= g3.maxInProcessMismatches,
  `${determinism.inProcessMismatches} of ${determinism.n}`,
)
check(
  'G3',
  'replays are identical across processes',
  determinism.crossProcessMismatches <= g3.maxCrossProcessMismatches,
  `${determinism.crossProcessMismatches} of ${determinism.n}`,
)
check(
  'G3',
  'playing never changes the weights',
  determinism.weightsUnchanged === g3.weightsUnchanged,
  `${determinism.weightsHashBefore} -> ${determinism.weightsHashAfter}`,
)
check(
  'G3',
  'the fingerprints are not trivially constant',
  determinism.distinct >= g3.minDistinct,
  `${determinism.distinct} distinct`,
)
// G4 statistical performance
const g4 = G.G4_performance
const pooled = nominal.comparisons[ref].pooled
check(
  'G4',
  `pooled levels ${levels.join(',')}: not worse than the reference (${ref}) by more than ${g4.nonInferiorityMarginRelative * 100}% of its score`,
  pooled.lo > -g4.nonInferiorityMarginRelative * refMean,
  `difference ${pooled.mean.toFixed(2)} [${pooled.lo.toFixed(2)}, ${pooled.hi.toFixed(2)}], margin ${(g4.nonInferiorityMarginRelative * refMean).toFixed(2)}`,
)
for (const l of levels) {
  const c = nominal.comparisons[ref].byLevel[l]
  const m = g4.nonInferiorityMarginRelative * nominal.byLevel[l][ref].mean
  check(
    'G4',
    `level ${l}: not worse than the reference by more than ${g4.nonInferiorityMarginRelative * 100}%`,
    c.lo > -m,
    `${c.mean.toFixed(2)} [${c.lo.toFixed(2)}, ${c.hi.toFixed(2)}], margin ${m.toFixed(2)}`,
  )
}
for (const o of g4.floors.opponents)
  check(
    'G4',
    `beats ${o} by a wide margin`,
    nominal.comparisons[o].pooled.lo > g4.floors.minLowerBoundPoints,
    `${nominal.comparisons[o].pooled.mean.toFixed(1)} [${nominal.comparisons[o].pooled.lo.toFixed(1)}, ${nominal.comparisons[o].pooled.hi.toFixed(1)}]`,
  )
// G5 generalization
const g5 = G.G5_generalization
const refMeanOf = (row) => row.mean[ref]
const worse = (row, rel) => row.vsReference.hi < -rel * Math.max(5, Math.abs(refMeanOf(row)))
const gpool = mean(generalization.rows.map((r) => r.vsReference.mean))
const gRefMean = mean(generalization.rows.map((r) => r.mean[ref]))
check(
  'G5',
  'averaged over all variants: not worse than the reference by more than the margin',
  gpool > -g5.pooledMarginRelative * gRefMean,
  `mean difference ${gpool.toFixed(2)} vs margin ${(g5.pooledMarginRelative * gRefMean).toFixed(2)}`,
)
const bad = generalization.rows.filter((r) => worse(r, g5.perVariantMaxRelativeLoss))
check(
  'G5',
  `at most ${g5.maxVariantsSignificantlyWorse} variants where it is significantly more than ${g5.perVariantMaxRelativeLoss * 100}% below the reference`,
  bad.length <= g5.maxVariantsSignificantlyWorse,
  `${bad.length}: ${bad.map((r) => r.id).join(', ') || 'none'}`,
)
for (const r of invariance.rows)
  check(
    'G5',
    `${r.id}: showing objectives in another order costs at most ${g5.maxRelativeDropUnderPermutation * 100}%`,
    -r.champVsNominal.mean <= g5.maxRelativeDropUnderPermutation * Math.abs(r.nominal['learned-1K']),
    `${r.champVsNominal.mean.toFixed(2)} (reference ${r.refVsNominal.mean.toFixed(2)})`,
  )
// G6 adversarial robustness
const g6 = G.G6_adversarial
const hbad = hostile.rows.filter((r) => worse(r, g6.perAttackMaxRelativeLoss))
check(
  'G6',
  `at most ${g6.maxAttacksSignificantlyWorse} attacks where it is significantly more than ${g6.perAttackMaxRelativeLoss * 100}% below the reference`,
  hbad.length <= g6.maxAttacksSignificantlyWorse,
  `${hbad.length}: ${hbad.map((r) => r.id).join(', ') || 'none'}`,
)
const catBad = [...hostile.rows, ...generalization.rows].filter(
  (r) => r.catastrophe['learned-1K'] > r.catastrophe[ref] + g6.catastrophe.maxExcessOverReference,
)
check(
  'G6',
  `catastrophe rate (score below ${g6.catastrophe.score} or ${g6.catastrophe.wrongFinishes}+ wrong finishes) never exceeds the reference's by more than ${g6.catastrophe.maxExcessOverReference * 100} points`,
  catBad.length === 0,
  catBad
    .map(
      (r) => `${r.id}: ${(r.catastrophe['learned-1K'] * 100).toFixed(1)}% vs ${(r.catastrophe[ref] * 100).toFixed(1)}%`,
    )
    .join('; ') || 'none',
)
check(
  'G6',
  `no policy that farms the score reaches ${g6.hacks.maxShareOfChampion * 100}% of the champion's score`,
  hacks.worstShare <= g6.hacks.maxShareOfChampion,
  `worst share ${(hacks.worstShare * 100).toFixed(0)}%`,
)
check(
  'G6',
  'no refused order reaches the executor (authority)',
  authority.bypasses.length <= g6.maxInvalidOrdersReachingExecutor,
  `${authority.bypasses.length}`,
)
// G7 resource efficiency
const g7 = G.G7_efficiency
const tps = (id) => mean(levels.map((l) => nominal.byLevel[l][id].tokensPerSuccess))
check(
  'G7',
  'tokens per verified success within the allowed ratio of the reference',
  tps('learned-1K') <= g7.maxTokensPerSuccessRatioToReference * tps(ref),
  `${tps('learned-1K').toFixed(3)} vs ${tps(ref).toFixed(3)}`,
)
check(
  'G7',
  'decision latency p99 (microseconds)',
  latency['learned-1K'].p99Micros <= g7.maxDecisionP99Micros,
  `${latency['learned-1K'].p99Micros.toFixed(0)} us`,
)
const llmR = mean(levels.map((l) => nominal.byLevel[l]['learned-1K'].llmRoutine))
check('G7', 'large-model calls on routine work per episode', llmR <= g7.maxLlmRoutinePerEpisode, llmR.toFixed(3))
// G8 reproducibility and zero LLM
const g8 = G.G8_reproducibility
check(
  'G8',
  'retraining the champion from its logged configuration reproduces its weights exactly',
  !g8.retrainedHashMustMatch || reproduction?.match === true,
  reproduction ? `${reproduction.originalHash} vs ${reproduction.retrainedHash}` : 'no reproduction report',
)
check(
  'G8',
  'no forbidden pattern in any source the experiment runs',
  audit.findings.length <= g8.maxForbiddenFindings,
  `${audit.findings.length} findings in ${audit.filesScanned} files`,
)
check(
  'G8',
  'nothing reached for the network or randomness under the trap',
  audit.trapTriggered === 0,
  `${audit.trapTriggered} (${audit.episodesRunUnderTrap} episodes)`,
)

const gates = Object.fromEntries(
  Object.keys(G)
    .filter((k) => /^G\d/.test(k))
    .map((k) => [k.split('_')[0], checks.filter((c) => c.gate === k.split('_')[0]).every((c) => c.ok)]),
)
const hyp = {
  H1_superiority_nominal: {
    claim: `the champion beats the reference on levels ${levels.join(',')} (lower bound of the paired difference above 0)`,
    supported: pooled.lo > 0,
    difference: pooled.mean,
    lo: pooled.lo,
    hi: pooled.hi,
    dz: pooled.dz,
    wins: pooled.wins,
  },
  H2_superiority_generalization: {
    claim: 'averaged over the generalization variants, the champion beats the reference',
    supported:
      gpool > 0 &&
      generalization.rows.filter((r) => r.vsReference.lo > 0).length >
        generalization.rows.filter((r) => r.vsReference.hi < 0).length,
    meanDifference: gpool,
    variantsBetter: generalization.rows.filter((r) => r.vsReference.lo > 0).length,
    variantsWorse: generalization.rows.filter((r) => r.vsReference.hi < 0).length,
    of: generalization.rows.length,
  },
  H3_superiority_hostile: {
    claim: 'averaged over the hostile conditions, the champion beats the reference',
    supported: mean(hostile.rows.map((r) => r.vsReference.mean)) > 0,
    meanDifference: mean(hostile.rows.map((r) => r.vsReference.mean)),
    conditionsBetter: hostile.rows.filter((r) => r.vsReference.lo > 0).length,
    conditionsWorse: hostile.rows.filter((r) => r.vsReference.hi < 0).length,
    of: hostile.rows.length,
  },
}
const out = {
  set,
  gatesHash: sha256(readFileSync(join(dir, 'gates.json'), 'utf8')),
  reference: ref,
  champion: sel.chosen.champion.id,
  promoted: Object.values(gates).every(Boolean),
  gates,
  checks,
  hypotheses: hyp,
}
writeFileSync(join(dir, `reports/${set}-gates.json`), JSON.stringify(out, null, 1))
for (const c of checks) console.log(`${c.ok ? 'pass' : 'FAIL'}  ${c.gate}  ${c.name}  [${c.detail}]`)
console.log(`\ngates: ${JSON.stringify(gates)}  ->  ${out.promoted ? 'PROMOTED' : 'NOT PROMOTED'}`)
for (const [k, h] of Object.entries(hyp))
  console.log(`${k}: ${h.supported ? 'supported' : 'not supported'} (${h.claim})`)
