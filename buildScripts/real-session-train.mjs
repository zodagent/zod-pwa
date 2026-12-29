// Evolve the game player on the real-harness game, in parallel workers. Zero credits: the models are scripted stand-ins. Every generation is logged; the champion is the generation-end
// mean weights with the best score on VALIDATION games (seeds the training never plays).
//   bun run buildScripts/real-game-train.mjs --seed 1 [--gens 150] [--pop 32] [--sessions 6] [--workers 14] [--dir research/real-game]
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import {
  SESSION_SHAPE as GAME_SHAPE,
  SESSION_WEIGHTS as GAME_WEIGHTS,
  startSessionWeights as startWeights,
} from '../src/client/runtime/micro/real/session-policy.js'

// Fitness: what the tasks paid for correctness, minus what they cost, weighted (the cost units are small next to the pay, and the aim is fewer requests at equal correctness)
export const COST_WEIGHT = 10
const fitnessOf = (r) => (r.outcome - COST_WEIGHT * r.cost) / r.tasks

import { rng } from '../src/client/runtime/micro/rng.js'

const argv = process.argv.slice(2)
const flag = (k, d) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : d)
const seed = Number(flag('seed', 1))
const gens = Number(flag('gens', 150))
const pop = Number(flag('pop', 32))
const games = Number(flag('sessions', 6))
const workers = Number(flag('workers', Math.max(1, os.cpus().length - 2)))
const dir = flag('dir', 'research/real-session')
const sigma = Number(flag('sigma', 0.15))
const rate = Number(flag('rate', 6))
const VAL = { base: 300000, n: 60 } // validation sessions: never trained on, used only to choose
mkdirSync(join(dir, 'logs'), { recursive: true })
mkdirSync(join(dir, 'checkpoints'), { recursive: true })
const log = (o) =>
  appendFileSync(join(dir, `logs/train-s${seed}.jsonl`), `${JSON.stringify({ ts: new Date().toISOString(), ...o })}\n`)

const pool = Array.from({ length: workers }, () => new Worker(new URL('./real-session-worker.mjs', import.meta.url)))
const idle = [...pool]
const waiting = []
const pending = new Map()
let nextId = 0
for (const w of pool)
  w.onmessage = (e) => {
    pending.get(e.data.id)(e.data)
    pending.delete(e.data.id)
    const next = waiting.shift()
    if (next) next(w)
    else idle.push(w)
  }
const evaluate = (weights, seeds) =>
  new Promise((resolve) => {
    const id = nextId++
    pending.set(id, resolve)
    const go = (w) => w.postMessage({ id, weights: weights && Array.from(weights), seeds })
    const w = idle.pop()
    if (w) go(w)
    else waiting.push(go)
  })

const r = rng(seed * 7919 + 13)
let mean = startWeights(r)
const n = mean.length
const rankShape = (fit) => {
  const order = fit.map((_, i) => i).sort((a, b) => fit[a] - fit[b])
  const rank = new Float64Array(fit.length)
  order.forEach((i, pos) => {
    rank[i] = pos / (fit.length - 1) - 0.5
  })
  return rank
}
const valSeeds = Array.from({ length: VAL.n }, (_, i) => VAL.base + i)
const t0 = Date.now()
log({ type: 'run', seed, gens, pop, games, sigma, rate, weights: GAME_WEIGHTS, shape: GAME_SHAPE })
let best = { val: Number.NEGATIVE_INFINITY, weights: null, gen: -1 }
const rules = await evaluate(null, valSeeds)
log({ type: 'rules', ...rules, fit: fitnessOf(rules) })
console.log(
  `rules alone on the validation sessions: fitness ${fitnessOf(rules).toFixed(3)} (correct ${(rules.correct / rules.tasks).toFixed(3)}, cost/task ${(rules.cost / rules.tasks).toFixed(3)})`,
)
const first = await evaluate(mean, valSeeds)
best = { val: fitnessOf(first), weights: Float64Array.from(mean), gen: -1 }
log({ type: 'val', gen: -1, fit: fitnessOf(first) })
for (let g = 0; g < gens; g++) {
  const eps = Array.from({ length: games }, (_, i) => 700000 + seed * 100003 + g * games + i) // the generation's sessions, the same for every candidate
  const noise = []
  const jobs = []
  for (let k = 0; k < pop / 2; k++) {
    const e = new Float64Array(n)
    for (let i = 0; i < n; i++) e[i] = r.gauss()
    for (const sign of [1, -1]) {
      noise.push(e.map((x) => x * sign))
      jobs.push(
        evaluate(
          mean.map((m, i) => m + sign * sigma * e[i]),
          eps,
        ),
      )
    }
  }
  const res = await Promise.all(jobs)
  const fit = res.map(fitnessOf)
  const rank = rankShape(fit)
  const step = new Float64Array(n)
  for (let k = 0; k < noise.length; k++) for (let i = 0; i < n; i++) step[i] += rank[k] * noise[k][i]
  mean = mean.map((m, i) => m + (step[i] * sigma * rate) / fit.length)
  const avg = fit.reduce((a, b) => a + b, 0) / fit.length
  log({ type: 'gen', g, best: Math.max(...fit), avg })
  if ((g + 1) % 5 === 0 || g === gens - 1) {
    const v = await evaluate(mean, valSeeds)
    const fv = fitnessOf(v)
    log({ type: 'val', gen: g, ...v, fit: fv })
    if (fv > best.val) best = { val: fv, weights: Float64Array.from(mean), gen: g }
    console.log(
      `gen ${g + 1}/${gens}  pop avg ${avg.toFixed(2)}  validation ${fv.toFixed(3)} (best ${best.val.toFixed(3)} at ${best.gen + 1}) correct ${(v.correct / v.tasks).toFixed(3)} cost/task ${(v.cost / v.tasks).toFixed(3)} replays ${(v.replays / v.n).toFixed(1)}/session renders ${(v.renders / v.n).toFixed(1)}/session  ${((Date.now() - t0) / 1000 / (g + 1)).toFixed(1)} s/gen`,
    )
  }
}
const id = `real-session-s${seed}`
writeFileSync(
  join(dir, `checkpoints/${id}.json`),
  JSON.stringify({
    id,
    seed,
    shape: GAME_SHAPE,
    trainable: GAME_WEIGHTS,
    gen: best.gen,
    validation: best.val,
    weights: Array.from(best.weights, (w) => +w.toFixed(6)),
  }),
)
log({ type: 'done', id, validation: best.val, gen: best.gen, seconds: Math.round((Date.now() - t0) / 1000) })
console.log(
  `${id}: validation ${best.val.toFixed(3)} at generation ${best.gen + 1}, ${GAME_WEIGHTS} weights, ${Math.round((Date.now() - t0) / 1000)} s`,
)
for (const w of pool) w.terminate()
process.exit(0)
