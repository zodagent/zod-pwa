// The magic-number study: train a tiny network to set every number, then judge it against today's constants AND against the best constants one could tune by
// hand (on the same kind of world, and, as an upper bound for constants, re-tuned for each changed world). A tuned constant is still a hard rule: the network
// is worth having only if it beats those, above all when the world changes.
import { fixedPolicy, knobWorld, TODAY } from './knobs.js'
import { paramCount } from './net.js'
import { subSeed } from './rng.js'
import { evaluate, train } from './train.js'

const GRIDS = {
  steps: [3, 5, 8, 12, 16, 24, 40, 60],
  wait: [0.3, 0.6, 1.2, 2.5, 5, 10, 20, 40],
  timeout: [5, 10, 20, 45, 90, 150],
  keep: [0, 2, 4, 6, 8, 10, 12],
  chars: [1000, 3000, 6000, 12000, 24000, 40000],
  agents: [1, 2, 3, 4, 5, 6, 8],
}
const KNOB = { stop: 'steps', wait: 'wait', timeout: 'timeout', keep: 'keep', read: 'chars', agents: 'agents' }
export const WORLDS_TESTED = [
  { label: 'as trained', over: {} },
  { label: 'slow provider (latency x3)', over: { latency: 3 } },
  { label: 'flaky tools (healing x4)', over: { heal: 4 } },
  { label: 'harder tasks (x2 the steps)', over: { hard: 2 } },
  { label: 'busy machine (+0.3 load)', over: { cpu: 0.3 } },
]

/** The best fixed number for each knob on this kind of world, found one knob at a time over a grid. */
export function tuneConstants(world, master, n, over = {}) {
  const best = { ...TODAY }
  for (const [type, knob] of Object.entries(KNOB)) {
    let bestCost = Number.POSITIVE_INFINITY
    let bestValue = best[knob]
    for (const v of GRIDS[knob]) {
      const cost = evaluate(world, fixedPolicy({ ...best, [knob]: v }), master, n, over)[type]
      if (cost < bestCost) {
        bestCost = cost
        bestValue = v
      }
    }
    best[knob] = bestValue
  }
  return best
}

/**
 * @param {{ runs?: number, seed?: number, hidden?: number, testEpisodes?: number, valEpisodes?: number, tuneEpisodes?: number, generations?: number, pop?: number, episodes?: number, onProgress?: (e: object) => void }} o
 */
export function knobStudy({
  runs = 6,
  seed = 1,
  hidden = 16,
  testEpisodes = 400,
  valEpisodes = 150,
  tuneEpisodes = 300,
  generations = 120,
  pop = 64,
  episodes = 16,
  onProgress,
}) {
  const world = knobWorld(hidden)
  const VAL = subSeed(seed, 1_000_001)
  const TEST = subSeed(seed, 2_000_003)
  const TUNE = subSeed(seed, 4_000_009)
  const trained = []
  for (let i = 0; i < runs; i++) {
    const { weights } = train({
      world,
      seed: subSeed(seed, i),
      generations,
      pop,
      episodes,
      sigma: 0.15,
      rate: 6,
      onGeneration: (g, best) => onProgress?.({ run: i, runs, g, generations, best }),
    })
    trained.push({ run: i, weights, val: evaluate(world, world.policy(weights), VAL, valEpisodes).score })
  }
  const pick = trained.reduce((a, b) => (b.val > a.val ? b : a))
  const tuned = tuneConstants(world, TUNE, tuneEpisodes)
  const worlds = WORLDS_TESTED.map(({ label, over }) => {
    const at = (policy) => evaluate(world, policy, TEST, testEpisodes, over)
    const retuned = tuneConstants(world, TUNE, tuneEpisodes, over)
    return {
      label,
      today: at(fixedPolicy(TODAY)),
      tuned: at(fixedPolicy(tuned)),
      retuned: at(fixedPolicy(retuned)),
      retunedValues: retuned,
      learned: at(world.policy(pick.weights)),
    }
  })
  return {
    hidden,
    parameters: paramCount(world.shape),
    runs,
    seed,
    picked: pick.run,
    spread: trained.map((t) => t.val).sort((a, b) => a - b),
    tuned,
    worlds,
    weights: Array.from(pick.weights, (v) => Math.fround(v)),
  }
}
