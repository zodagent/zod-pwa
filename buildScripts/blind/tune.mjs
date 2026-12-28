// The hand-written bar, searched as hard as a learned run is trained: random search, successive halving, a hill-climb, finalists chosen on VALIDATION scenarios, and then the
// best hand-written competitor on validation is named the reference. Every setting tried is logged. Uses only what the controller senses.
//   bun run buildScripts/blind/tune.mjs [--scale 1] [--dir research/blind-controller]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { scenario, seedsOf } from '../../src/client/runtime/micro/blind/levels.js'
import { COMPETITORS, DEFAULTS, makeHeuristic } from '../../src/client/runtime/micro/blind/policies.js'
import { playEpisode, potential } from '../../src/client/runtime/micro/blind/run.js'
import { rng } from '../../src/client/runtime/micro/rng.js'
import { VALIDATION } from './design.mjs'
import { args, EXPERIMENT, openLog, revision } from './lib.mjs'

const a = args()
const dir = a.dir ?? EXPERIMENT
const scale = Number(a.scale ?? 1)
mkdirSync(join(dir, 'checkpoints'), { recursive: true })
const log = openLog(join(dir, 'logs/tune/tune.jsonl'), {
  type: 'run',
  what: 'blind baseline tuning',
  scale,
  revision: revision(),
})
const LEVELS = VALIDATION.levels
let episodes = 0

/** Points over points available, averaged over levels and seeds (the same seeds for every setting: common random numbers). */
function relative(make, split, stream, perLevel, base) {
  let sum = 0
  for (const level of LEVELS)
    for (const sd of seedsOf(split, perLevel, base + stream * 1000)) {
      const scn = scenario(level, sd, split)
      sum += playEpisode(scn, sd, make(sd)).measures.score / potential(scn)
      episodes++
    }
  return sum / (LEVELS.length * perLevel)
}
const trainScore = (opts, stream, per) => relative(() => makeHeuristic(opts), 'train', stream, per, 0)

const r = rng(2025)
const randomOpts = () => ({
  escalateAfter: r.int(4),
  stopAfter: 1 + r.int(4),
  clsMin: r.next() * 0.6,
  useFast: r.chance(0.4),
  verify: ['always', 'never', 'cheap'][r.int(3)],
  ctxLimit: 0.5 + r.next() * 0.45,
  agentFirst: [-1, 0.3, 0.6, 9][r.int(4)],
  ask: r.chance(0.4),
  skill: r.chance(0.4),
  cache: r.chance(0.5),
  routine: r.chance(0.4),
  split: [0.3, 0.5, 0.8, 9][r.int(4)],
  recover: r.chance(0.9),
})
const keys = Object.keys(randomOpts())
const nudge = (o) => {
  const n = { ...o }
  const k = keys[r.int(keys.length)]
  const fresh = randomOpts()
  n[k] =
    typeof n[k] === 'number' && !['escalateAfter', 'stopAfter', 'agentFirst', 'split'].includes(k)
      ? Math.min(1, Math.max(0, n[k] + (r.next() - 0.5) * 0.3))
      : fresh[k]
  return n
}
const sc = (x) => Math.max(2, Math.round(x * scale))

let scored = [{ ...DEFAULTS }, ...Array.from({ length: sc(5000) }, randomOpts)].map((o) => ({
  o,
  s: trainScore(o, 1, 2),
}))
for (const { o, s } of scored) log.write({ type: 'config', stage: 'random', opts: o, score: +s.toFixed(5) })
scored.sort((x, y) => y.s - x.s)
const stage = (name, keep, stream, per) => {
  scored = scored.slice(0, keep).map(({ o }) => ({ o, s: trainScore(o, stream, per) }))
  scored.sort((x, y) => y.s - x.s)
  for (const { o, s } of scored) log.write({ type: 'config', stage: name, opts: o, score: +s.toFixed(5) })
}
stage('halving-1', sc(250), 2, 12)
stage('halving-2', Math.max(6, sc(25)), 3, 60)
let best = scored[0]
for (let i = 0; i < sc(1800); i++) {
  const o = nudge(best.o)
  const s = trainScore(o, 4, 16)
  if (s > trainScore(best.o, 4, 16) + 1e-9) {
    best = { o, s }
    log.write({ type: 'config', stage: 'climb', step: i, opts: o, score: +s.toFixed(5) })
  }
}
const onValidation = (make) => relative(make, 'val', 0, VALIDATION.n, VALIDATION.base)
const finalists = [best.o, ...scored.slice(0, 6).map((x) => x.o)]
const ranked = finalists.map((o) => ({ o, val: onValidation(() => makeHeuristic(o)) })).sort((x, y) => y.val - x.val)
for (const x of ranked) log.write({ type: 'finalist', opts: x.o, validation: +x.val.toFixed(5) })
const tuned = ranked[0]
writeFileSync(
  join(dir, 'checkpoints/tuned-heuristic.json'),
  JSON.stringify({ opts: tuned.o, validation: tuned.val, episodes }, null, 1),
)
const table = COMPETITORS(tuned.o)
  .map((p) => ({ id: p.id, validation: onValidation(p.make) }))
  .sort((x, y) => y.validation - x.validation)
for (const t of table) log.write({ type: 'reference-candidate', ...t })
const hand = table.filter((t) => t.id !== 'random')
writeFileSync(
  join(dir, 'checkpoints/reference.json'),
  JSON.stringify({ id: hand[0].id, validation: hand[0].validation, table, tuned: tuned.o, episodes }, null, 1),
)
log.write({ type: 'done', episodes, reference: hand[0].id })
console.log(`tuned in ${episodes} episodes; reference ${hand[0].id} ${hand[0].validation.toFixed(3)}`)
for (const t of table) console.log(`  ${t.id.padEnd(14)} ${t.validation.toFixed(3)}`)
