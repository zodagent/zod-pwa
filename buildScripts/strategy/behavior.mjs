// What the champion actually DOES, described on the development seeds (descriptive: nothing is chosen or gated with it): which operations it uses, how much of its score comes from
// its memory, and which inputs it leans on. The memory test is causal: the same weights are played with the hidden state reset at every tick, so the only thing removed is
// what the network remembers from one tick to the next.
//   bun run buildScripts/strategy/behavior.mjs
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pairedReport } from '../../src/client/runtime/micro/strategy/bench.js'
import { netPolicy } from '../../src/client/runtime/micro/strategy/net-policy.js'
import { playEpisode } from '../../src/client/runtime/micro/strategy/run.js'
import { scenario } from '../../src/client/runtime/micro/strategy/scenarios.js'
import { FEATURE_NAMES, OPS } from '../../src/client/runtime/micro/strategy/schema.js'
import { args, EXPERIMENT } from './lib.mjs'
import { LEVELS_MAIN, loadWorld, seedsFor } from './suites.mjs'

const a = args()
const dir = a.dir ?? EXPERIMENT
const world = await loadWorld(dir)
const seeds = seedsFor('dev', 200)
const jobs = LEVELS_MAIN.flatMap((l) => seeds.map((sd) => [l, sd]))
const run = (make) => jobs.map(([l, sd]) => playEpisode(scenario(l, sd, 'test'), sd, make(sd)))
const scores = (rs) => rs.map((r) => r.measures.score)
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length

/** Share of all orders that were each operation, over the runs. */
const usage = (rs) => {
  const total = rs.reduce((s, r) => s + r.st.stats.actions, 0)
  return Object.fromEntries(OPS.map((o, i) => [o.name, rs.reduce((s, r) => s + r.st.stats.ops[i], 0) / total]))
}

const ids = ['learned-1K', world.referenceId, 'greedy', 'learned-1K-stateless', 'learned-16K']
const base = run(world.players['learned-1K'].make)
const out = {
  set: 'dev',
  n: jobs.length,
  levels: LEVELS_MAIN,
  usage: Object.fromEntries(ids.map((id) => [id, usage(id === 'learned-1K' ? base : run(world.players[id].make))])),
}

// memory: the same weights with the hidden state reset every tick
const c = world.champion
const noMemory = run(() => netPolicy(c.weights, { ...c.shape, stateless: true }))
out.memory = {
  champion: mean(scores(base)),
  withoutMemory: mean(scores(noMemory)),
  difference: pairedReport(scores(noMemory), scores(base), 21),
}

// inputs: the score lost when one input is held at 0
const ablate = (i) => (make) => (seed) => {
  const inner = make(seed)
  return (obs, legal, first) => {
    const x = Float64Array.from(obs)
    x[i] = 0
    return inner(x, legal, first)
  }
}
const sub = jobs.filter((_, k) => k % 2 === 0)
const subRun = (make) => sub.map(([l, sd]) => playEpisode(scenario(l, sd, 'test'), sd, make(sd)).measures.score)
const ref = subRun(world.players['learned-1K'].make)
out.inputs = FEATURE_NAMES.map((name, i) => {
  const r = pairedReport(subRun(ablate(i)(world.players['learned-1K'].make)), ref, 31)
  return { name, loss: -r.mean, lo: -r.hi, hi: -r.lo }
}).sort((x, y) => y.loss - x.loss)
writeFileSync(join(dir, 'reports/behavior.json'), JSON.stringify(out, null, 1))
console.log(
  JSON.stringify({ memory: out.memory, top: out.inputs.slice(0, 8), usage: out.usage['learned-1K'] }, null, 1),
)
