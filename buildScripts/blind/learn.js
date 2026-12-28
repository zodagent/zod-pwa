// Training a controller by interaction alone: an evolution strategy whose only source of information is the episode's points. No teacher, no imitation, no hand-written
// controller anywhere in this path (a test scans for it). Fitness is points over the points available in the scenario, so a long level does not dominate a short one.

import { netPolicy } from '../../src/client/runtime/micro/blind/controller.js'
import { scenario } from '../../src/client/runtime/micro/blind/levels.js'
import { playEpisode, potential } from '../../src/client/runtime/micro/blind/run.js'
import { train } from '../../src/client/runtime/micro/train.js'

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
      const sd = seed - (seed % 3) // the train residue class
      const scn = scenario(level, sd, 'train')
      return { score: playEpisode(scn, sd, decide).measures.score / potential(scn) }
    },
    policy: (w) => netPolicy(w, shape),
    init: (mean) => {
      if (from) mean.set(from)
    },
    features: [],
    actions: [],
    safe: 0,
    capability: 'blind-controller',
    inputSchema: 'blind.sense.v1',
    vocab: 'blind.act.v1',
    nullAction: 'wait',
    abstainAction: null,
  }
}

/** Evolution in curriculum stages, each starting where the last stopped. */
export function evolve({ shape, seed, stages, pop = 64, episodes = 24, sigma = 0.08, onGeneration }) {
  let w = null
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
