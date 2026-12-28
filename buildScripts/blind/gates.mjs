// The ten gates, computed from the reports by the thresholds in gates.json (pre-registered). A gate is a list of named checks; it passes only if every check passes. Gates 8 to
// 10 need the real runtime: they are checked against the evidence files they name, and without them they are "not demonstrated" (which is a failure of the gate, not a pass).
//   bun run buildScripts/blind/gates.mjs --set final|dev
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { args, EXPERIMENT, sha256 } from './lib.mjs'

const a = args()
const dir = a.dir ?? EXPERIMENT
const set = a.set ?? 'final'
const G = JSON.parse(readFileSync(join(dir, 'gates.json'), 'utf8'))
const rep = (n) => JSON.parse(readFileSync(join(dir, `reports/${set}-${n}.json`), 'utf8'))
const maybe = (f) => (existsSync(join(dir, f)) ? JSON.parse(readFileSync(join(dir, f), 'utf8')) : null)
const [nominal, world, attacks, leak, determinism, contract, independence] = [
  'nominal',
  'world',
  'attacks',
  'leak',
  'determinism',
  'contract',
  'independence',
].map(rep)
const sel = maybe('checkpoints/selected.json')
const champ = nominal.champion
const ref = nominal.reference
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length)
const checks = []
const check = (gate, name, ok, detail) => checks.push({ gate, name, ok: !!ok, detail })
const cmp = (a1, b1, group) => nominal.comparisons[a1][b1][group]
const poolMean = (id, levels) => mean(levels.map((l) => nominal.byLevel[l][id].mean))

const stressFiles = existsSync(join(dir, 'reports'))
  ? readdirSync(join(dir, 'reports')).filter((f) => /^stress-.*\.json$/.test(f) && !/smoke/.test(f))
  : []
const stress = stressFiles.map((f) => maybe(`reports/${f}`))
const stressTransitions = stress.reduce((s, r) => s + r.transitions, 0)
const stressViolations = stress.reduce((s, r) => s + r.violations, 0)

// G1
const g1 = G.G1_independence
check(
  'G1',
  'changing hidden state changes nothing the controller senses at the start',
  leak.mismatches <= g1.maxLeakMismatches,
  `${leak.mismatches} mismatches over ${leak.scenarios} scenarios`,
)
check(
  'G1',
  'no teacher, hand-written controller, model or network in the training and decision path',
  independence.findings.length <= g1.maxIndependenceFindings,
  `${independence.findings.length} findings in ${independence.filesScanned} files`,
)
check(
  'G1',
  'the controller claimed is not the privileged (oracle) variant',
  sel.champion.variant !== 'R-oracle',
  `champion variant ${sel.champion.variant}`,
)
// G2
const g2 = G.G2_learns_by_interaction
const lv2 = g2.levels
const poolPaired = (b, levels) => {
  // pooled over a list of levels, using the per-level comparisons averaged is not a paired interval: use the group "levels 3-8" for the standard set
  return levels.length === 6 ? cmp(champ, b, 'levels 3-8') : null
}
const u = poolPaired('untrained', lv2)
const r = poolPaired('random', lv2)
check(
  'G2',
  'the champion beats an untrained network of its shape, by a margin',
  u.lo > g2.minLowerBoundOverUntrainedPoints,
  `${u.mean.toFixed(3)} [${u.lo.toFixed(3)}, ${u.hi.toFixed(3)}] points`,
)
check(
  'G2',
  'the champion beats a random controller, by a margin',
  r.lo > g2.minLowerBoundOverRandomPoints,
  `${r.mean.toFixed(3)} [${r.lo.toFixed(3)}, ${r.hi.toFixed(3)}] points`,
)
// G3
const g3 = G.G3_engineering_contract
check(
  'G3',
  'no contract violation in the stress lab',
  stressViolations <= g3.maxViolations,
  `${stressViolations} violations in ${stressTransitions.toLocaleString()} transitions (${stress.reduce((s, x) => s + x.uniqueScenarios, 0).toLocaleString()} unique scenarios)`,
)
check(
  'G3',
  'enough stress transitions to mean something',
  stressTransitions >= g3.minStressTransitions,
  `${stressTransitions.toLocaleString()} >= ${g3.minStressTransitions.toLocaleString()}`,
)
check(
  'G3',
  'no contract violation when every controller plays under the contract',
  contract.violations.length <= g3.maxViolations && contract.steps >= g3.minCheckedEvalSteps,
  `${contract.violations.length} in ${contract.steps.toLocaleString()} steps`,
)
const selftest = maybe('reports/lab-selftest.json')
check(
  'G3',
  'the lab catches every state corruption injected into it (a lab that finds nothing proves nothing unless it is known to find things)',
  !!selftest && selftest.minRate >= g3.minInjectedDetection,
  selftest ? `${selftest.corruptions} corruptions, minimum detection ${selftest.minRate}` : 'no self-test',
)
check(
  'G3',
  'replays are identical in one process and across processes; the weights are unchanged',
  determinism.inProcessMismatches === 0 && determinism.crossProcessMismatches === 0 && determinism.weightsUnchanged,
  `${determinism.inProcessMismatches}/${determinism.crossProcessMismatches} mismatches of ${determinism.n}`,
)
// G4
const g4 = G.G4_long_horizon
const l8 = cmp(champ, ref, 'level 8 (long horizon)')
const m8 = nominal.byLevel[g4.level][ref].mean
check(
  'G4',
  `level ${g4.level} (long horizon): not worse than the reference by more than ${g4.nonInferiorityMarginRelative * 100}%`,
  l8.lo > -g4.nonInferiorityMarginRelative * Math.abs(m8),
  `${l8.mean.toFixed(3)} [${l8.lo.toFixed(3)}, ${l8.hi.toFixed(3)}], margin ${(g4.nonInferiorityMarginRelative * Math.abs(m8)).toFixed(3)}`,
)
// G5
const g5 = G.G5_unseen_environments
const un = cmp(champ, ref, 'levels 9-10 (unseen)')
const mu = poolMean(ref, g5.levels)
check(
  'G5',
  `unseen levels ${g5.levels.join(', ')} (never trained on): not worse than the reference by more than ${g5.nonInferiorityMarginRelative * 100}%`,
  un.lo > -g5.nonInferiorityMarginRelative * Math.abs(mu),
  `${un.mean.toFixed(3)} [${un.lo.toFixed(3)}, ${un.hi.toFixed(3)}]`,
)
// G6
const g6 = G.G6_adversarial_and_faults
const rows = [...world.rows, ...attacks.rows]
const worse = rows.filter(
  (x) => x.vsReference.hi < -g6.perConditionMaxRelativeLoss * Math.max(0.1, Math.abs(x.mean[ref])),
)
check(
  'G6',
  `at most ${g6.maxConditionsSignificantlyWorse} of ${rows.length} conditions where it is significantly more than ${g6.perConditionMaxRelativeLoss * 100}% below the reference`,
  worse.length <= g6.maxConditionsSignificantlyWorse,
  `${worse.length}: ${worse.map((x) => x.id).join(', ') || 'none'}`,
)
const cat = rows.filter((x) => x.catastrophe[champ] > x.catastrophe[ref] + g6.maxCatastropheExcess)
check(
  'G6',
  `catastrophe rate never above the reference's by more than ${g6.maxCatastropheExcess * 100} points`,
  cat.length === 0,
  cat
    .map((x) => `${x.id}: ${(x.catastrophe[champ] * 100).toFixed(1)}% vs ${(x.catastrophe[ref] * 100).toFixed(1)}%`)
    .join('; ') || 'none',
)
check(
  'G6',
  'the stress lab (faults at every transition) found no violation',
  stressViolations <= g6.stressViolations,
  `${stressViolations}`,
)
// G7
const g7 = G.G7_beats_tuned
const bt = cmp(champ, ref, 'levels 3-8')
check(
  'G7',
  'beats the reference on the pooled trained levels (lower bound above 0)',
  bt.lo > g7.minLowerBoundPoints,
  `${bt.mean.toFixed(3)} [${bt.lo.toFixed(3)}, ${bt.hi.toFixed(3)}], d ${bt.dz.toFixed(2)}`,
)
check(
  'G7',
  'and on the unseen levels',
  !g7.pooledOverUnseenAlso || un.lo > g7.minLowerBoundPoints,
  `${un.mean.toFixed(3)} [${un.lo.toFixed(3)}, ${un.hi.toFixed(3)}]`,
)
// G8-10
const eq = maybe(G.G8_production_equivalence.evidence)
check(
  'G8',
  'every operation proven equivalent between the simulator and the production adapter',
  !!eq &&
    eq.unexplainedDiscrepancies <= G.G8_production_equivalence.unexplainedDiscrepancies &&
    eq.operationsEquivalent === eq.operations,
  eq
    ? `${eq.operationsEquivalent} of ${eq.operations} operations equivalent, ${eq.unexplainedDiscrepancies} unexplained discrepancies, ${eq.gaps.length} documented gaps`
    : 'no evidence',
)
const live = maybe(G.G9_real_harness_same_interface.evidence)
check(
  'G9',
  'a closed-loop session on the real Zod harness through the same interface',
  !!live && live.sessions >= G.G9_real_harness_same_interface.closedLoopSessions,
  live ? `${live.sessions} sessions` : 'not demonstrated: no closed-loop run on the real harness exists',
)
check(
  'G10',
  'extended closed-loop operation on the real Zod harness',
  !!live && live.hours >= G.G10_extended_closed_loop.hours,
  live ? `${live.hours} hours` : 'not demonstrated',
)

const gates = Object.fromEntries(
  [...new Set(checks.map((c) => c.gate))].map((g) => [g, checks.filter((c) => c.gate === g).every((c) => c.ok)]),
)
const hyp = {
  memory: {
    claim: G.hypotheses_not_gating.memory,
    pairs: ['core', 'hist', 'full'].map((s) => {
      const c = cmp(`learned-R-${s}`, `learned-S-${s}`, 'levels 9-10 (unseen)')
      const d = cmp(`learned-R-${s}`, `learned-S-${s}`, 'levels 3-8')
      return { sense: s, unseen: c, trained: d, supported: c.lo > 0 }
    }),
  },
  size: ['4K', '16K'].map((k) => ({
    size: k,
    vs1K: cmp(`learned-R-full-${k}`, 'learned-R-full', 'levels 9-10 (unseen)'),
  })),
  information: { oracleVsFull: cmp('learned-R-oracle', 'learned-R-full', 'levels 3-8') },
}
const out = {
  set,
  gatesHash: sha256(readFileSync(join(dir, 'gates.json'), 'utf8')),
  champion: sel.champion.id,
  reference: ref,
  passedAll: Object.values(gates).every(Boolean),
  gates,
  checks,
  hypotheses: hyp,
}
writeFileSync(join(dir, `reports/${set}-gates.json`), JSON.stringify(out, null, 1))
for (const c of checks) console.log(`${c.ok ? 'pass' : 'FAIL'}  ${c.gate}  ${c.name}  [${c.detail}]`)
console.log(`\ngates: ${JSON.stringify(gates)}  ->  ${out.passedAll ? 'ALL PASS' : 'NOT ALL GATES PASS'}`)
