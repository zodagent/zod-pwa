// A study: train many independent micro-policies, pick the best on validation seeds, and report it on test seeds nobody trained or chose on, next to the
// baselines (today's "ask the decision model every step", a hand-written rule, fixed heartbeats). Also re-runs the winner in changed worlds to show where it breaks.
import { calibrationError, confidenceOf, fitCalibration, load, manifestOf } from './decision.js'
import { subSeed } from './rng.js'
import { alwaysAsk, evaluate, fixedBeat, policyFrom, ruleArousal, ruleGate, testSeed, train, WORLDS } from './train.js'

const BASELINES = {
  decision: { 'ask every step': alwaysAsk, 'rule gate': ruleGate },
  pulse: { 'beat 1s': fixedBeat(3), 'beat 5s': fixedBeat(2), 'beat 30s': fixedBeat(1), 'rule arousal': ruleArousal },
}
// How hard each world is to train for: the heartbeat's episodes are an hour long, so it gets a smaller search.
const TRAINING = {
  decision: { generations: 200, pop: 96, episodes: 32, sigma: 0.15, rate: 6 },
  pulse: { generations: 80, pop: 48, episodes: 12, sigma: 0.15, rate: 6 },
}
// Worlds the winner was not trained in: the same policy, a harder or different harness.
const SHIFTS = {
  decision: [
    { label: 'as trained', over: {} },
    { label: 'noisier vitals (0.30)', over: { noise: 0.3 } },
    { label: 'more look-alike trouble (0.50)', over: { ambiguity: 0.5 } },
    { label: 'decision model weaker (80%)', over: { dmAccuracy: 0.8 } },
    { label: 'decision model stronger (98%)', over: { dmAccuracy: 0.98 } },
    { label: 'big model cheap (cost 2)', over: { big: 2 } },
  ],
  pulse: [
    { label: 'as trained', over: {} },
    { label: 'more trouble (2x while working)', over: { troubleWork: 1 / 120 } },
    { label: 'less trouble (half)', over: { troubleWork: 1 / 480, troubleIdle: 1 / 4800 } },
    { label: 'longer work bursts', over: { burst: 600 } },
  ],
}

/** A decide() from a loaded package: an abstention becomes the world's safe answer (ask the decision model), anything else is the best candidate. */
const asDecide = (world, rt) => (f) => {
  const e = rt.decide(f)
  return e.abstain ? world.safe : e.best
}

/** [margin, was it right] for every step the policy decided by itself, against the oracle answer the world records (never shown to the policy). */
function collectPairs(world, rt, master, n) {
  const pairs = []
  const defer = world.actions.indexOf(world.abstainAction)
  let last = null
  const decide = (f) => {
    last = rt.decide(f)
    return last.best
  }
  const trace = (_f, a, oracle) => {
    if (a !== defer) pairs.push([last.margin, a === oracle])
  }
  for (let i = 0; i < n; i++) world.run(testSeed(master, i), decide, { trace })
  return pairs
}

/** Ship only if it beats the hand-written rule by a real margin and does not give up success to do it. */
export function verdict(micro, rule, beat, runs, ruleName) {
  const reasons = []
  const edge = Math.max(0.05 * Math.abs(rule.score), 0.1)
  if (micro.score < rule.score + edge)
    reasons.push(
      `does not beat ${ruleName} by a real margin (${micro.score.toFixed(2)} vs ${rule.score.toFixed(2)}, needs +${edge.toFixed(2)})`,
    )
  if (micro.success !== undefined && micro.success < rule.success - 0.01) reasons.push('gives up success to save cost')
  if (beat / runs < 0.5) reasons.push(`only ${beat} of ${runs} trained runs beat the rule: training is not reliable`)
  return { ship: reasons.length === 0, reasons }
}

/** How big it is and how fast it answers, on this machine. */
function footprint(rt, n) {
  const f = Array.from({ length: n }, (_, i) => Math.sin(i) * 0.5)
  const t0 = performance.now()
  const reps = 20000
  for (let i = 0; i < reps; i++) rt.decide(f)
  const parameters = rt.manifest.model.parameters
  return {
    parameters,
    bytes: parameters * 4,
    jsonBytes: JSON.stringify(rt.manifest).length,
    microsPerDecision: ((performance.now() - t0) * 1000) / reps,
  }
}

/**
 * @param {{ world: 'decision' | 'pulse', runs?: number, seed?: number, testEpisodes?: number, valEpisodes?: number, overrides?: object, onProgress?: (e: object) => void }} o
 */
export function study({
  world: name,
  runs = 8,
  seed = 1,
  testEpisodes = 1000,
  valEpisodes = 300,
  overrides = {},
  onProgress,
}) {
  const world = WORLDS[name]
  if (!world) throw new Error(`unknown world: ${name}`)
  const cfg = { ...(world.training ?? TRAINING[name]), ...overrides }
  const reflex = world.kind === 'reflex'
  const VAL = subSeed(seed, 1_000_001)
  const TEST = subSeed(seed, 2_000_003)
  const trained = []
  for (let i = 0; i < runs; i++) {
    const s = subSeed(seed, i)
    const { weights } = train({
      world,
      seed: s,
      ...cfg,
      onGeneration: (g, best) => onProgress?.({ run: i, runs, g, generations: cfg.generations, best }),
    })
    const d = policyFrom(world, weights)
    trained.push({
      run: i,
      seed: s,
      weights,
      val: evaluate(world, d, VAL, valEpisodes).score,
      test: evaluate(world, d, TEST, testEpisodes),
    })
  }
  const pick = trained.reduce((a, b) => (b.val > a.val ? b : a))
  const base = Object.fromEntries(
    Object.entries(world.rules ?? BASELINES[name]).map(([k, d]) => [k, evaluate(world, d, TEST, testEpisodes)]),
  )
  const ref = reflex ? null : name === 'decision' ? base['ask every step'] : base['beat 1s']
  const saved = (m) => (reflex ? 0 : name === 'decision' ? 1 - m.cost / ref.cost : 1 - m.beats / ref.beats)
  const refPolicy = reflex ? world.rules[`always ${world.nullAction}`] : name === 'decision' ? alwaysAsk : fixedBeat(3)
  const rulePolicy = reflex ? world.rules.rule : name === 'decision' ? ruleGate : ruleArousal
  const shifts = (world.shifts ?? SHIFTS[name]).map(({ label, over }) => {
    const refShift = evaluate(world, refPolicy, TEST, Math.min(testEpisodes, 400), over)
    const one = (d) => evaluate(world, d, TEST, Math.min(testEpisodes, 400), over)
    const micro = one(policyFrom(world, pick.weights))
    const rule = one(rulePolicy)
    return { label, micro, rule, ref: refShift }
  })
  const scores = trained.map((t) => t.test.score).sort((a, b) => a - b)
  const ruleName = world.ruleName ?? (name === 'decision' ? 'rule gate' : 'rule arousal')
  const beatRule = trained.filter((t) => t.test.score > base[ruleName].score).length

  // The package: calibrate confidence on one validation set, choose the abstain threshold on another, report on the test set.
  let manifest = manifestOf(world, pick.weights)
  let calibrated = null
  let sweep = []
  let ece = null
  if (world.abstainAction) {
    const rt0 = load(manifest)
    const calibration = fitCalibration(collectPairs(world, rt0, VAL, valEpisodes * 2))
    const VAL2 = subSeed(seed, 3_000_007)
    sweep = [0, 0.5, 0.7, 0.8, 0.9, 0.95].map((theta) => {
      const rt = load({ ...manifest, calibration, abstain_below: theta })
      return { theta, ...evaluate(world, asDecide(world, rt), VAL2, valEpisodes) }
    })
    const best = sweep.reduce((a, b) => (b.score > a.score ? b : a))
    manifest = { ...manifest, calibration, abstain_below: best.theta }
    const rt = load(manifest)
    calibrated = evaluate(world, asDecide(world, rt), TEST, testEpisodes)
    const pairs = collectPairs(world, rt, TEST, Math.min(testEpisodes, 400))
    ece = {
      calibrated: calibrationError(pairs.map(([m, ok]) => [confidenceOf(calibration, m), ok])),
      rawMarginSquashed: calibrationError(pairs.map(([m, ok]) => [m / (1 + m), ok])), // m/(1+m): an arbitrary 0-1 squash, to show a margin is not a probability
      steps: pairs.length,
    }
  }
  const final = calibrated || pick.test
  const rt = load(manifest)
  const out = {
    world: name,
    seed,
    runs,
    config: cfg,
    trained: trained.map(({ run, seed: s, val, test }) => ({ run, seed: s, val, test })),
    spread: { min: scores[0], median: scores[Math.floor(scores.length / 2)], max: scores.at(-1), beatRule },
    picked: pick.run,
    micro: pick.test,
    calibrated,
    calibration: { threshold: manifest.abstain_below, sweep, ece },
    baselines: base,
    saved: { micro: saved(final), ...Object.fromEntries(Object.entries(base).map(([k, m]) => [k, saved(m)])) },
    verdict: verdict(final, base[ruleName], beatRule, runs, ruleName),
    footprint: footprint(rt, world.features.length),
    shifts,
  }
  out.package = {
    ...manifest,
    evaluation: {
      seed,
      testEpisodes,
      final,
      baselines: base,
      verdict: out.verdict,
      calibration: ece,
      footprint: out.footprint,
    },
  }
  return out
}
