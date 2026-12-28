// The hand-written bar, tuned as hard as the learned controllers are trained. The heuristic has thirteen settings; this searches them with about as many simulated
// episodes as one learned run uses (random search, successive halving, then a hill-climb), chooses among the finalists on the VALIDATION scenarios exactly as the learned
// candidates are chosen, and then names the best hand-written competitor on validation: the reference every claim of superiority is measured against.
//   bun run buildScripts/strategy/tune-baseline.mjs [--scale 1] [--dir research/strategic-controller]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { rng } from '../../src/client/runtime/micro/rng.js'
import { benchmark, column } from '../../src/client/runtime/micro/strategy/bench.js'
import { panel } from '../../src/client/runtime/micro/strategy/competitors.js'
import { levelRef, trainSeedOf } from '../../src/client/runtime/micro/strategy/learn.js'
import { HEURISTIC, makeHeuristic } from '../../src/client/runtime/micro/strategy/policies.js'
import { playEpisode } from '../../src/client/runtime/micro/strategy/run.js'
import { scenario } from '../../src/client/runtime/micro/strategy/scenarios.js'
import { VALIDATION } from './design.mjs'
import { args, EXPERIMENT, openLog, revision } from './lib.mjs'

const a = args()
const dir = a.dir ?? EXPERIMENT
const scale = Number(a.scale ?? 1)
mkdirSync(join(dir, 'checkpoints'), { recursive: true })
const log = openLog(join(dir, 'logs/tune/tune.jsonl'), {
  type: 'run',
  what: 'baseline tuning',
  scale,
  revision: revision(),
})
const LEVELS = VALIDATION.levels
let episodes = 0

/** Score over the default heuristic's score, averaged over levels and seeds (the same seeds for every setting: common random numbers). */
function relative(opts, stream, perLevel) {
  const h = makeHeuristic(opts)
  let sum = 0
  for (const level of LEVELS)
    for (let i = 0; i < perLevel; i++) {
      const sd = trainSeedOf(stream, i)
      sum += playEpisode(scenario(level, sd, 'train'), sd, h).measures.score / levelRef(level)
      episodes++
    }
  return sum / (LEVELS.length * perLevel)
}

const r = rng(2024)
const randomOpts = () => ({
  verify: r.chance(0.85),
  explore: r.chance(0.8),
  exploreTo: 0.3 + 0.7 * r.next(),
  jev: r.chance(0.85),
  llm: r.chance(0.85),
  delegate: r.chance(0.85),
  delegateAll: r.chance(0.3),
  patience: 1 + r.int(3),
  abandon: [2, 3, 4, 99][r.int(4)],
  invest: r.chance(0.7),
  ctxLimit: 0.6 + 0.4 * r.next(),
  jevBelow: 0.3 + 0.5 * r.next(),
  skillBelow: [0.01, 0.34, 0.67, 1.01][r.int(4)],
})
const nudge = (o) => {
  const n = { ...o }
  const k = Object.keys(randomOpts())[r.int(13)]
  const fresh = randomOpts()
  n[k] =
    typeof n[k] === 'number' && !['patience', 'abandon', 'skillBelow'].includes(k)
      ? Math.min(1, Math.max(0, n[k] + (r.next() - 0.5) * 0.3))
      : fresh[k]
  return n
}
const sc = (x) => Math.round(x * scale)

// 1. random search, 2. successive halving, 3. hill-climb from the best, 4. finalists on validation
let pool = Array.from({ length: sc(8000) }, () => randomOpts())
pool = [{ ...HEURISTIC }, ...pool]
let scored = pool.map((o) => ({ o, s: relative(o, 7001, 3) }))
for (const { o, s } of scored) log.write({ type: 'config', stage: 'random', opts: o, score: +s.toFixed(5) })
scored.sort((x, y) => y.s - x.s)
const stage = (name, keep, stream, per) => {
  scored = scored.slice(0, keep).map(({ o }) => ({ o, s: relative(o, stream, per) }))
  scored.sort((x, y) => y.s - x.s)
  for (const { o, s } of scored) log.write({ type: 'config', stage: name, opts: o, score: +s.toFixed(5) })
}
stage('halving-1', sc(300), 7002, 20)
stage('halving-2', Math.max(8, sc(30)), 7003, 100)
let best = scored[0]
for (let i = 0; i < sc(2000); i++) {
  const o = nudge(best.o)
  const s = relative(o, 7004, 40)
  if (s > relative(best.o, 7004, 40) + 1e-9) {
    best = { o, s }
    log.write({ type: 'config', stage: 'climb', step: i, opts: o, score: +s.toFixed(5) })
  }
}
const finalists = [best.o, ...scored.slice(0, 7).map((x) => x.o)]
const onValidation = (make) => {
  const res = benchmark({ p: make }, { levels: LEVELS, split: 'val', n: VALIDATION.n, base: VALIDATION.base })
  return LEVELS.reduce((s, l) => s + column(res, l, 'p').mean / levelRef(l), 0) / LEVELS.length
}
const ranked = finalists.map((o) => ({ o, val: onValidation(() => makeHeuristic(o)) })).sort((x, y) => y.val - x.val)
for (const x of ranked) log.write({ type: 'finalist', opts: x.o, validation: +x.val.toFixed(5) })
const tuned = ranked[0]
writeFileSync(
  join(dir, 'checkpoints/baseline-tuned.json'),
  JSON.stringify({ opts: tuned.o, validation: tuned.val, episodes }, null, 1),
)

// the hand-written competitor to beat: the best of the panel on validation
const hand = panel(tuned.o).filter((x) => !['random', 'llm-first'].includes(x.id))
const table = hand
  .map((x) => ({ id: x.id, validation: onValidation(x.make) }))
  .sort((x, y) => y.validation - x.validation)
for (const t of table) log.write({ type: 'reference-candidate', ...t, validation: +t.validation.toFixed(5) })
writeFileSync(
  join(dir, 'checkpoints/reference.json'),
  JSON.stringify({ id: table[0].id, validation: table[0].validation, table, tuned: tuned.o, episodes }, null, 1),
)
log.write({ type: 'done', episodes, reference: table[0].id })
console.log(
  `tuned in ${episodes} episodes; validation ${tuned.val.toFixed(3)} (default 1.0); reference: ${table[0].id} ${table[0].validation.toFixed(3)}`,
)
for (const t of table) console.log(`  ${t.id.padEnd(18)} ${t.validation.toFixed(3)}`)
