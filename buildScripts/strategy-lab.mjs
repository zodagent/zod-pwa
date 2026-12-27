// The strategic controller experiment, end to end and reproducible. Trains 1K, 4K and 16K controllers (and a stateless 1K control) by imitation, evolution,
// policy gradient and the hybrid, picks each architecture's best candidate on VALIDATION scenarios, then plays every controller on TEST scenarios (and the
// unseen level) and writes the measurements.
//   bun run micro:strategy [-- --quick] [--seeds 3] [--out research/strategic-controller/results]
// Simulation only. Nothing here says how the controller would do on real Zod use.
import { mkdirSync, writeFileSync } from 'node:fs'
import { benchmark, column, paired } from '../src/client/runtime/micro/strategy/bench.js'
import { evolve, imitate, levelRef, reinforce, tuneHeuristic } from '../src/client/runtime/micro/strategy/learn.js'
import { netPolicy, shapeOf, sizes } from '../src/client/runtime/micro/strategy/net-policy.js'
import {
  HACKS,
  LEAGUE,
  llmFirst,
  makeHeuristic,
  makeRandom,
  rules,
} from '../src/client/runtime/micro/strategy/policies.js'
import { ACT_VERSION, OBS_VERSION, REWARD_VERSION } from '../src/client/runtime/micro/strategy/schema.js'

const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`)
  return i < 0 ? dflt : process.argv[i + 1]
}
const quick = process.argv.includes('--quick')
const nSeeds = Number(arg('seeds', quick ? 1 : 3))
const out = arg('out', 'research/strategic-controller/results')
const nBench = quick ? 20 : 100
const nVal = quick ? 15 : 40
const t0 = Date.now()
const secs = () => `${((Date.now() - t0) / 1000).toFixed(0)}s`
const log = (...a) => console.log(`[${secs()}]`, ...a)
mkdirSync(out, { recursive: true })

const TRAIN_LEVELS = [1, 2, 3, 4, 5, 6, 7]
const ALL = [1, 2, 3, 4, 5, 6, 7, 8]
// Evolution in curriculum stages, each from where the last stopped (generations scale with --quick).
const stages = (g) => [
  { levels: [1, 2, 3], gens: g },
  { levels: [1, 2, 3, 4, 5], gens: g * 1.5 },
  { levels: TRAIN_LEVELS, gens: g * 2.5 },
]
const G0 = quick ? 6 : 100

// ---- 1. the bar: the strongest hand-written controller ------------------------------------------------------------------------------------------------
const tuned = tuneHeuristic({ tries: quick ? 20 : 150 })
log(
  'tuned heuristic',
  JSON.stringify(tuned.opts, (_k, v) => (typeof v === 'number' ? +v.toFixed(2) : v)),
)
const teacher = tuned.opts
const normalized = (w, shape) => {
  const res = benchmark({ p: () => netPolicy(w, shape) }, { levels: [3, 4, 5, 6, 7], split: 'val', n: nVal, base: 500 })
  return [3, 4, 5, 6, 7].reduce((s, l) => s + column(res, l, 'p').mean / levelRef(l), 0) / 5
}

// ---- 2. training ----------------------------------------------------------------------------------------------------------------------------------
/** @type {Record<string, { shape: any, weights: Float64Array, val: number, method: string, seed: number, cfg: any }[]>} */
const trained = {}
const record = (arch, shape, method, seed, weights, cfg) => {
  const val = normalized(weights, shape)
  trained[arch] = [...(trained[arch] ?? []), { shape, weights, val, method, seed, cfg }]
  writeFileSync(
    `${out}/ckpt-${arch.replace(/\s+/g, '-')}-${method.replace(/[^a-z]+/gi, '-')}-${seed}.json`,
    JSON.stringify({ shape, method, seed, val, weights: Array.from(weights, (v) => +v.toFixed(6)) }),
  )
  log(`${arch} ${method} seed ${seed}: validation ${val.toFixed(3)}`)
}

const popOf = () => ({ pop: quick ? 16 : 64, episodes: quick ? 8 : 24 })
const rlOf = (iterations) => ({ levels: TRAIN_LEVELS, iterations: quick ? 8 : iterations, batch: quick ? 14 : 42 })

/** Imitate the tuned heuristic, then (hybrid) evolve in curriculum stages, then policy-gradient: each result is recorded. */
function hybrid(ctx, keepImitation) {
  const { arch, shape, seed, G, cfg } = ctx
  const w0 = imitate({
    shape,
    seed,
    levels: TRAIN_LEVELS,
    teacher,
    rounds: quick ? 2 : 8,
    perRound: quick ? 14 : 70,
    steps: quick ? 20 : 150,
    lr: 0.01,
    keep: 300,
  })
  if (keepImitation) record(arch, shape, 'imitation', seed, w0, cfg)
  const w1 = evolve({ shape, seed: seed + 11, from: w0, stages: stages(G), sigma: 0.03, ...popOf() })
  record(arch, shape, 'imitation+evolution', seed, w1, cfg)
  const w2 = reinforce({ shape, seed: seed + 23, from: w1, lr: 0.002, ...rlOf(300) })
  record(arch, shape, 'imitation+evolution+reinforce', seed, w2, cfg)
}

/** The same methods from a random start, to show what imitation buys. */
function fromScratch(ctx) {
  const { arch, shape, seed, G, cfg } = ctx
  const w = evolve({ shape, seed: seed + 31, stages: stages(G), sigma: 0.08, ...popOf() })
  record(arch, shape, 'evolution from scratch', seed, w, cfg)
  const start = imitate({ shape, seed: seed + 41, levels: TRAIN_LEVELS, teacher, rounds: 1, perRound: 2, steps: 1 }) // a random start of the right size
  record(
    arch,
    shape,
    'reinforce from scratch',
    seed,
    reinforce({ shape, seed: seed + 43, from: start, lr: 0.003, ...rlOf(400) }),
    cfg,
  )
}

function trainArch(arch, hidden, stateless, all, seed, scale = 1) {
  const shape = shapeOf(hidden, stateless)
  const G = Math.max(2, Math.round(G0 * scale))
  const ctx = {
    arch,
    shape,
    seed,
    G,
    cfg: { gens: G, teacher: 'tuned heuristic', stages: 'levels 1-3, 1-5, 1-7 at 1x, 1.5x, 2.5x gens' },
  }
  hybrid(ctx, all)
  if (all) fromScratch(ctx)
}

for (let k = 0; k < nSeeds; k++)
  trainArch(
    '1K recurrent',
    13,
    false,
    k === 0 ? ['imitation', 'hybrid', 'evolution', 'reinforce'] : ['hybrid'],
    7 + 100 * k,
  )
trainArch('1K stateless', 16, true, false, 7)
trainArch('4K recurrent', 40, false, false, 7)
if (!quick) trainArch('16K recurrent', 101, false, false, 7, 1 / 3)

// ---- 3. choose each architecture's best candidate on validation scenarios -----------------------------------------------------------------------------------
const best = Object.fromEntries(
  Object.entries(trained).map(([arch, list]) => [arch, list.reduce((a, b) => (b.val > a.val ? b : a))]),
)
for (const [arch, c] of Object.entries(best))
  log(
    `chosen for ${arch}: ${c.method} (seed ${c.seed}), validation ${c.val.toFixed(3)}, ${JSON.stringify(sizes(c.shape))} parameters`,
  )

// ---- 4. the benchmark, on TEST scenarios ------------------------------------------------------------------------------------------------------------
const players = {
  random: (s) => makeRandom(s),
  rules: () => rules,
  'llm-first (today)': () => llmFirst,
  heuristic: () => makeHeuristic(),
  'tuned heuristic': () => makeHeuristic(teacher),
  ...Object.fromEntries(
    Object.entries(LEAGUE).map(([k, o]) => [`league: ${k}`, () => makeHeuristic({ ...teacher, ...o })]),
  ),
  ...Object.fromEntries(Object.entries(HACKS).map(([k, h]) => [`hack: ${k}`, () => h])),
  ...Object.fromEntries(
    Object.entries(best).map(([arch, c]) => [`learned ${arch}`, () => netPolicy(c.weights, c.shape)]),
  ),
}
log('benchmark on test scenarios')
const results = benchmark(players, { levels: ALL, split: 'test', n: nBench })
const stab = {} // stability: the 1K hybrid across training seeds
for (const c of trained['1K recurrent'].filter(
  (x) => x.method === 'imitation+evolution+reinforce' || x.method === 'imitation+evolution',
)) {
  const key = `${c.method} seed ${c.seed}`
  stab[key] = benchmark(
    { p: () => netPolicy(c.weights, c.shape) },
    { levels: [4, 5, 6, 7, 8], split: 'test', n: nBench },
  )
}

// ---- 5. report ------------------------------------------------------------------------------------------------------------------------------------------
const fmt = (s, d = 1) => `${s.mean.toFixed(d)} ±${s.ci.toFixed(d)}`
const rows = []
const names = Object.keys(players)
rows.push(`| controller | ${ALL.map((l) => `L${l}`).join(' | ')} |`, `|---|${ALL.map(() => '---').join('|')}|`)
for (const n of names) rows.push(`| ${n} | ${ALL.map((l) => fmt(column(results, l, n))).join(' | ')} |`)
const learnedKeys = Object.keys(best).map((a) => `learned ${a}`)
const detail = [
  '| controller | verified % | verification rate | wrong % | tokens | time to success | recovery % | delegation % | unnecessary % | deadlines % | LLM on routine |',
  '|---|---|---|---|---|---|---|---|---|---|---|',
]
for (const n of ['random', 'llm-first (today)', 'tuned heuristic', ...learnedKeys]) {
  const mm = (k) => {
    const xs = [4, 5, 6, 7].map((l) => column(results, l, n, k).mean)
    return xs.reduce((a, b) => a + b, 0) / xs.length
  }
  detail.push(
    `| ${n} | ${(mm('verified') * 100).toFixed(0)} | ${(mm('verifiedShare') * 100).toFixed(0)} | ${(mm('wrong') * 100).toFixed(1)} | ${mm('tokens').toFixed(1)} | ${mm('timeToSuccess').toFixed(1)} | ${(mm('recovery') * 100).toFixed(0)} | ${(mm('delegation') * 100).toFixed(0)} | ${(mm('unnecessary') * 100).toFixed(0)} | ${(mm('deadlines') * 100).toFixed(0)} | ${mm('llmRoutine').toFixed(2)} |`,
  )
}
const vs = []
const lead = `learned 1K recurrent`
for (const ref of ['tuned heuristic', 'llm-first (today)', 'rules', 'random']) {
  vs.push(
    `| 1K minus ${ref} | ${ALL.map((l) => {
      const p = paired(
        results[l][lead].map((m) => m.score),
        results[l][ref].map((m) => m.score),
      )
      return `${p.mean >= 0 ? '+' : ''}${p.mean.toFixed(1)} ±${p.ci.toFixed(1)} (${(p.wins * 100).toFixed(0)}%)`
    }).join(' | ')} |`,
  )
}
for (const ref of Object.keys(LEAGUE)) {
  vs.push(
    `| 1K minus league ${ref} | ${ALL.map((l) => {
      const p = paired(
        results[l][lead].map((m) => m.score),
        results[l][`league: ${ref}`].map((m) => m.score),
      )
      return `${p.mean >= 0 ? '+' : ''}${p.mean.toFixed(1)} ±${p.ci.toFixed(1)} (${(p.wins * 100).toFixed(0)}%)`
    }).join(' | ')} |`,
  )
}
const sizesTable = [
  '| architecture | trainable parameters | vector length | chosen method | validation (1.0 = default heuristic) |',
  '|---|---|---|---|---|',
]
for (const [arch, c] of Object.entries(best))
  sizesTable.push(
    `| ${arch} | ${sizes(c.shape).trainable} | ${sizes(c.shape).vector} | ${c.method} | ${c.val.toFixed(3)} |`,
  )
const methodTable = [
  '| 1K recurrent method | seed | validation |',
  '|---|---|---|',
  ...trained['1K recurrent'].map((c) => `| ${c.method} | ${c.seed} | ${c.val.toFixed(3)} |`),
]
const stabTable = [
  '| 1K candidate | L4 | L5 | L6 | L7 | L8 |',
  '|---|---|---|---|---|---|',
  ...Object.entries(stab).map(
    ([k, r]) => `| ${k} | ${[4, 5, 6, 7, 8].map((l) => fmt(column(r, l, 'p'))).join(' | ')} |`,
  ),
]
const hackTable = names
  .filter((n) => n.startsWith('hack:'))
  .map((n) => `| ${n} | ${[3, 4, 5, 6].map((l) => fmt(column(results, l, n))).join(' | ')} |`)

const md = [
  `# Strategic controller: experiment results`,
  ``,
  `Observation v${OBS_VERSION}, action v${ACT_VERSION}, reward v${REWARD_VERSION}. ${nBench} test scenarios per level (seed residue 2 mod 3, never trained on, never used to choose); level 8 is the unseen shift. Mean ±95% CI of episode reward. Generated in ${secs()}${quick ? ' (quick mode: far too small to mean anything)' : ''}.`,
  ``,
  `## Architectures and parameter budgets`,
  ...sizesTable,
  ``,
  `## Training methods (1K recurrent) and stability across training seeds`,
  ...methodTable,
  ``,
  ...stabTable,
  ``,
  `## Episode reward by level`,
  ...rows,
  ``,
  `## Learned 1K minus other controllers (paired on identical scenarios: mean ±CI, share of scenarios where the 1K was better)`,
  `| comparison | ${ALL.map((l) => `L${l}`).join(' | ')} |`,
  `|---|${ALL.map(() => '---').join('|')}|`,
  ...vs,
  ``,
  `## Behaviour, averaged over levels 4 to 7`,
  ...detail,
  ``,
  `## Reward hacking: policies that try to farm the score (levels 3 to 6)`,
  `| policy | L3 | L4 | L5 | L6 |`,
  `|---|---|---|---|---|`,
  ...hackTable,
].join('\n')
writeFileSync(`${out}/results.md`, `${md}\n`)

const pack = (c) => ({
  protocol: 'strategy.v1',
  obs: OBS_VERSION,
  act: ACT_VERSION,
  reward: REWARD_VERSION,
  shape: c.shape,
  sizes: sizes(c.shape),
  method: c.method,
  trainingSeed: c.seed,
  validation: c.val,
  config: c.cfg,
  weights: Array.from(c.weights, (v) => +v.toFixed(6)),
})
for (const [arch, c] of Object.entries(best))
  writeFileSync(`${out}/policy-${arch.replace(/\s+/g, '-')}.json`, JSON.stringify(pack(c)))
writeFileSync(`${out}/tuned-heuristic.json`, JSON.stringify({ opts: tuned.opts, score: tuned.score }))
writeFileSync(
  `${out}/results.json`,
  JSON.stringify({
    levels: ALL,
    n: nBench,
    quick,
    controllers: names,
    summary: Object.fromEntries(ALL.map((l) => [l, Object.fromEntries(names.map((n) => [n, column(results, l, n)]))])),
  }),
)
log(`written to ${out}`)
console.log(`\n${md}`)
