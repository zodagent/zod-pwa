// Training the strategic controller. Three methods, compared on the same footing, all producing a flat weight vector the runtime loads as is:
//   imitation     supervised learning from the strategic heuristic's orders, with DAgger rounds (the policy plays, the teacher labels what it reached)
//   evolution     a search on the game's own reward, in curriculum stages (levels 1, then 1-2, ... then all), from the imitated weights or from scratch
//   reinforce     a policy gradient (REINFORCE with a per-level normalised baseline), from the imitated weights or from scratch
// The training pipeline is kept apart from the runtime: the runtime only needs net-policy.js and the weights. Training uses the train split only; level 8
// (unseen) is never trained on.

import { rng, subSeed } from '../rng.js'
import { makeLearner } from '../rnn-grad.js'
import { train } from '../train.js'
import { legalVector, netPolicy, samplingPolicy } from './net-policy.js'
import { HEURISTIC, makeHeuristic } from './policies.js'
import { playEpisode } from './run.js'
import { scenario } from './scenarios.js'
import { GROUPS, OPS, OUT } from './schema.js'

export const learnerFor = (shape) => makeLearner(shape, GROUPS)

/** The nth training seed of a stream: always in the train residue class (a multiple of 3). */
export const trainSeedOf = (stream, n) => (subSeed(stream, n) % 1_000_000) * 3

const refCache = new Map()
/** What the strategic heuristic scores on a level (training seeds): the yardstick that makes rewards of long and short levels comparable. */
export function levelRef(level) {
  if (!refCache.has(level)) {
    const seeds = Array.from({ length: 30 }, (_, i) => trainSeedOf(4242, i))
    const h = makeHeuristic()
    const mean =
      seeds.reduce((s, sd) => s + playEpisode(scenario(level, sd, 'train'), sd, h).measures.score, 0) / seeds.length
    refCache.set(level, Math.max(5, Math.abs(mean)))
  }
  return refCache.get(level)
}

// ---- imitation -------------------------------------------------------------------------------------------------------------------------------------

/** The labels a teacher's order gives: its operation, and the target and agent where the operation has them. */
const labelOf = (o) => [
  o.op,
  OPS[o.op].target ? OUT.target[0] + o.target : -1,
  OPS[o.op].agent ? OUT.agent[0] + o.agent : -1,
]

/**
 * Play runs with `weights` mixed with the teacher at rate `beta` (null: the teacher alone) and record every tick with what the teacher would order there.
 * @param {number[]} levels
 * @param {number[]} seeds
 */
export function collectTeacher(levels, seeds, weights, shape, beta, teacherOpts = {}) {
  return seeds.map((seed, i) => {
    const teacher = typeof teacherOpts === 'function' ? teacherOpts(seed) : makeHeuristic(teacherOpts)
    const own = weights ? netPolicy(weights, shape) : null
    const mix = rng(seed ^ 0x2545f491)
    const ep = { xs: [], legal: [], ys: [] }
    const decide = (obs, legal, first) => {
      const t = teacher(obs, legal)
      ep.xs.push(Float64Array.from(obs))
      ep.legal.push(legalVector(legal, t.op))
      ep.ys.push(labelOf(t))
      const mine = own ? own(obs, legal, first) : t
      return mix.chance(beta) ? mine : t
    }
    const level = levels[i % levels.length]
    playEpisode(scenario(level, seed, 'train'), seed, decide)
    return ep
  })
}

/**
 * Imitate the heuristic, DAgger style, over the given levels.
 * @param {{ shape: any, seed: number, levels: number[], teacher?: object | ((seed: number) => import('./policies.js').Policy), rounds?: number, perRound?: number, steps?: number, lr?: number, smooth?: number, keep?: number, onRound?: (r: number, i: any) => void }} o
 */
export function imitate({
  shape,
  seed,
  levels,
  teacher = {},
  rounds = 6,
  perRound = 60,
  steps = 120,
  lr = 0.02,
  smooth = 0.05,
  keep = 200,
  onRound,
}) {
  const L = learnerFor(shape)
  const w = L.initWeights(seed)
  const state = L.newAdam()
  let data = []
  for (let round = 0; round < rounds; round++) {
    const seeds = Array.from({ length: perRound }, (_, i) => trainSeedOf(seed * 131 + round, i))
    data = data.concat(collectTeacher(levels, seeds, round === 0 ? null : w, shape, 0.5, teacher)).slice(-keep)
    const info = L.adam(w, data, steps, lr, state, smooth)
    onRound?.(round, { ...info, states: data.reduce((n, e) => n + e.xs.length, 0) })
  }
  return w
}

// ---- evolution -------------------------------------------------------------------------------------------------------------------------------------

/** The trainer's world: an episode on a level drawn from `over.levels`, scored against the heuristic's own score there (so 1.0 means "as good as the heuristic"). */
export function esWorld(shape, from) {
  return {
    shape,
    params:
      shape.inputs * shape.hidden +
      shape.hidden * shape.hidden +
      shape.hidden +
      shape.hidden * shape.outputs +
      shape.outputs,
    run: (seed, decide, over) => {
      const level = over.levels[(seed >>> 3) % over.levels.length]
      const sd = seed - (seed % 3)
      return { score: playEpisode(scenario(level, sd, 'train'), sd, decide).measures.score / levelRef(level) }
    },
    policy: (w) => netPolicy(w, shape),
    init: (mean) => {
      if (from) mean.set(from)
    },
    features: [],
    actions: [],
    safe: 0,
    capability: 'strategic-controller',
    inputSchema: 'strategy.obs.v1',
    vocab: 'strategy.act.v1',
    nullAction: 'wait',
    abstainAction: null,
  }
}

/**
 * Evolution in curriculum stages: each stage trains on its levels, starting from where the last stopped.
 * @param {{ shape: any, seed: number, from?: ArrayLike<number> | null, stages: { levels: number[], gens: number }[], pop?: number, episodes?: number, sigma?: number, onGeneration?: (stage: number, g: number, best: number, mean: number) => void }} o
 */
export function evolve({ shape, seed, from = null, stages, pop = 64, episodes = 24, sigma = 0.04, onGeneration }) {
  let w = from
  stages.forEach((stage, k) => {
    w = train({
      world: esWorld(shape, w),
      seed: seed + k,
      generations: stage.gens,
      pop,
      episodes,
      sigma,
      over: { levels: stage.levels },
      onGeneration: (g, best, mean) => onGeneration?.(k, g, best, mean),
    }).weights
  })
  return w
}

// ---- policy gradient ---------------------------------------------------------------------------------------------------------------------------------

/** Returns to go with discount `gamma`. */
function returnsTo(rewards, gamma) {
  const g = new Float64Array(rewards.length)
  let acc = 0
  for (let t = rewards.length - 1; t >= 0; t--) g[t] = acc = rewards[t] + gamma * acc
  return g
}

/** One batch of sampled episodes with their advantages (returns minus the level's mean, over the level's spread). */
function rolloutBatch(w, shape, levels, stream, batch, gamma) {
  const eps = Array.from({ length: batch }, (_, i) => {
    const level = levels[i % levels.length]
    const seed = trainSeedOf(stream, i)
    const log = { xs: [], legal: [], ys: [] }
    const trace = []
    playEpisode(scenario(level, seed, 'train'), seed, samplingPolicy(w, shape, rng(seed ^ 0x68e31da4), log), { trace })
    const scale = levelRef(level)
    return {
      ...log,
      level,
      G: returnsTo(
        trace.map((x) => x.reward / scale),
        gamma,
      ),
      wt: /** @type {number[]} */ ([]), // filled below: the advantage of every tick
    }
  })
  for (const level of new Set(levels)) {
    const mine = eps.filter((e) => e.level === level)
    const all = mine.flatMap((e) => Array.from(e.G))
    const m = all.reduce((a, b) => a + b, 0) / all.length
    const sd = Math.sqrt(all.reduce((a, b) => a + (b - m) ** 2, 0) / all.length) || 1
    for (const e of mine) e.wt = Array.from(e.G, (g) => (g - m) / sd)
  }
  return eps
}

/**
 * REINFORCE from the given weights (a copy is trained). One gradient step per batch of freshly sampled episodes.
 * @param {{ shape: any, seed: number, from: ArrayLike<number>, levels: number[], iterations?: number, batch?: number, lr?: number, gamma?: number, onIter?: (i: number, loss: number) => void }} o
 */
export function reinforce({
  shape,
  seed,
  from,
  levels,
  iterations = 200,
  batch = 40,
  lr = 0.003,
  gamma = 0.97,
  onIter,
}) {
  const L = learnerFor(shape)
  const w = Float64Array.from(from)
  const state = L.newAdam()
  for (let it = 0; it < iterations; it++) {
    const eps = rolloutBatch(w, shape, levels, seed * 7919 + it, batch, gamma)
    const info = L.adam(w, eps, 1, lr, state, 0, true)
    onIter?.(it, info.loss)
  }
  return w
}

// ---- the strongest hand-written controller -----------------------------------------------------------------------------------------------------------

/** Mean of score over the heuristic's own score, across levels, on the given seeds: 1.0 is "as good as the default heuristic". */
const relativeScore = (opts, levels, seeds) => {
  const h = makeHeuristic(opts)
  let sum = 0
  for (const level of levels) {
    for (const sd of seeds) sum += playEpisode(scenario(level, sd, 'train'), sd, h).measures.score / levelRef(level)
  }
  return sum / (levels.length * seeds.length)
}

/** A random setting of the heuristic's knobs. */
function randomOpts(r) {
  return {
    exploreTo: 0.4 + r.next() * 0.6,
    patience: 1 + r.int(3),
    abandon: [2, 3, 4, 99][r.int(4)],
    invest: r.chance(0.7),
    delegateAll: r.chance(0.3),
    llm: r.chance(0.85),
    verify: r.chance(0.9),
  }
}

/**
 * Random search over the heuristic's knobs on training seeds: the strongest hand-written controller this family can give, and the bar a learned policy has to clear.
 * @param {{ seed?: number, tries?: number, levels?: number[], episodes?: number }} [o]
 */
export function tuneHeuristic({ seed = 5, tries = 120, levels = [3, 4, 5, 6, 7], episodes = 10 } = {}) {
  const r = rng(seed)
  const seeds = Array.from({ length: episodes }, (_, i) => trainSeedOf(seed + 99, i))
  let best = { ...HEURISTIC }
  let bestScore = relativeScore(best, levels, seeds)
  for (let k = 0; k < tries; k++) {
    const o = { ...HEURISTIC, ...randomOpts(r) }
    const sc = relativeScore(o, levels, seeds)
    if (sc > bestScore) [best, bestScore] = [o, sc]
  }
  return { opts: best, score: bestScore }
}
