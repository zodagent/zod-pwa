// Training and testing of micro-policies, the same for every world. The trainer is an evolution strategy (the Flappy Bird way: try small random changes to
// the weights, keep moving toward the ones that scored better). The tester runs on seeds the trainer never saw: training seeds are even numbers, test odd.
import { forward, outputBias, top } from './net.js'
import { PULSE_ACTIONS, PULSE_FEATURES, runPulse } from './pulse.js'
import { REFLEX_WORLDS } from './reflexes.js'
import { rng, subSeed } from './rng.js'
import { ACTIONS, FEATURES, runEpisode } from './world.js'

/** @typedef {{ shape: { inputs: number, hidden: number, outputs: number }, run: (seed: number, decide: (f: number[], info?: any) => number, over?: any) => any, features: string[], actions: string[], safe: number, capability: string, inputSchema: string, vocab: string, nullAction: string, abstainAction: string | null, kind?: string, init?: (mean: Float64Array) => void, params?: number, policy?: (w: Float64Array) => any, rules?: Record<string, (f: number[]) => number>, ruleName?: string, training?: object, shifts?: { label: string, over: object }[] }} World */

/** @type {Record<string, World>}
 * A world a policy can live in: how big its network is, how one episode is played, which output is the safe fallback and how to score "doing nothing smart". */
export const WORLDS = {
  decision: {
    shape: { inputs: FEATURES.length, hidden: 10, outputs: ACTIONS.length },
    run: runEpisode,
    features: FEATURES,
    actions: ACTIONS,
    safe: ACTIONS.indexOf('defer'), // asking the decision model: today's behaviour
    capability: 'gate',
    inputSchema: 'gate.v1',
    vocab: 'gate.actions.v1',
    nullAction: 'continue', // no intervention needed
    abstainAction: 'defer', // not sure: hand the choice to the decision model
  },
  pulse: {
    shape: { inputs: PULSE_FEATURES.length, hidden: 8, outputs: PULSE_ACTIONS.length },
    run: runPulse,
    features: PULSE_FEATURES,
    actions: PULSE_ACTIONS,
    safe: PULSE_ACTIONS.indexOf('mid5'),
    capability: 'heartbeat',
    inputSchema: 'heartbeat.v1',
    vocab: 'heartbeat.levels.v1',
    nullAction: 'asleep', // no timer at all
    abstainAction: null,
  },
  ...REFLEX_WORLDS,
}

export const trainSeed = (master, i) => (subSeed(master, i) & ~1) >>> 0 // even
export const testSeed = (master, i) => (subSeed(master, i) | 1) >>> 0 // odd: never equal to a training seed

/** A decide() from weights. A margin above 0 makes the policy fall back to the safe output whenever it is not clearly sure. */
export function policyFrom(world, w, margin = 0) {
  const out = new Float64Array(world.shape.outputs)
  return (f) => {
    const { best, margin: m } = top(forward(world.shape, w, f, out))
    return m < margin ? world.safe : best
  }
}

/** Mean of every numeric result of a policy over `n` test episodes. */
export function evaluate(world, decide, master, n, over = {}) {
  /** @type {Record<string, number>} */
  const sum = {}
  for (let i = 0; i < n; i++) {
    const e = world.run(testSeed(master, i), decide, over)
    for (const k in e) if (typeof e[k] === 'number' || typeof e[k] === 'boolean') sum[k] = (sum[k] || 0) + +e[k]
  }
  return Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, v / n]))
}

/** The first weights of a policy: small random ones, then the world's own safe start (today's numbers, or a lean toward the safe output). */
function startMean(world, r) {
  const s = world.shape
  const mean = new Float64Array(world.params ?? s.inputs * s.hidden + s.hidden + s.hidden * s.outputs + s.outputs)
  for (let i = 0; i < mean.length; i++) mean[i] = r.gauss() * 0.3
  // Start on the safe side, so early policies behave like today's harness while they learn to trust themselves.
  if (world.init) world.init(mean)
  else mean[outputBias(s, world.safe)] = 0.3
  return mean
}

/** Rank shaping: only the order of the scores matters, so one lucky outlier cannot throw the update. */
function rankShape(fit) {
  const order = fit.map((_, i) => i).sort((a, b) => fit[a] - fit[b])
  const rank = new Float64Array(fit.length)
  order.forEach((i, pos) => {
    rank[i] = pos / (fit.length - 1) - 0.5
  })
  return rank
}

/** A candidate's mean score over the same episodes. */
function playAll(world, weights, eps, over) {
  const d = world.policy ? world.policy(weights) : policyFrom(world, weights)
  let s = 0
  for (const e of eps) s += world.run(e, d, over).score
  return s / eps.length
}

/** The direction that the better-ranked candidates pulled in: each candidate's noise, weighted by its rank. */
function weightedSum(rank, noise, n) {
  const step = new Float64Array(n)
  for (let k = 0; k < noise.length; k++) for (let i = 0; i < n; i++) step[i] += rank[k] * noise[k][i]
  return step
}

/**
 * Train one policy. Different `seed` values are independent runs (own start, own episodes): that is how many can be trained and compared.
 * @param {{ world: World, seed: number, generations?: number, pop?: number, episodes?: number, sigma?: number, rate?: number, over?: object, onGeneration?: (g: number, best: number, mean: number) => void }} o
 */
export function train({
  world,
  seed,
  generations = 200,
  pop = 96,
  episodes = 32,
  sigma = 0.15,
  rate = 6,
  over = {},
  onGeneration,
}) {
  const r = rng(seed)
  let mean = startMean(world, r)
  const n = mean.length
  const history = []
  for (let g = 0; g < generations; g++) {
    // Every candidate in a generation plays the same episodes, so a better score means a better policy, not an easier draw.
    const eps = Array.from({ length: episodes }, (_, i) => trainSeed(seed, g * episodes + i))
    const noise = []
    const fit = []
    for (let k = 0; k < pop / 2; k++) {
      const eps0 = new Float64Array(n)
      for (let i = 0; i < n; i++) eps0[i] = r.gauss()
      for (const sign of [1, -1]) {
        fit.push(
          playAll(
            world,
            mean.map((m, i) => m + sign * sigma * eps0[i]),
            eps,
            over,
          ),
        )
        noise.push(eps0.map((x) => x * sign))
      }
    }
    const rank = rankShape(fit)
    const step = weightedSum(rank, noise, n)
    mean = mean.map((m, i) => m + (step[i] * sigma * rate) / fit.length)
    const best = Math.max(...fit)
    const avg = fit.reduce((a, b) => a + b, 0) / fit.length
    history.push({ g, best, avg })
    onGeneration?.(g, best, avg)
  }
  return { weights: mean, history }
}

// ---- the same, for worlds whose physics is asynchronous (real code that awaits a file store) --------------------------------------------------------

async function playAllAsync(world, weights, eps, over) {
  const d = world.policy ? world.policy(weights) : policyFrom(world, weights)
  let s = 0
  for (const e of eps) s += (await world.run(e, d, over)).score
  return s / eps.length
}

/** Mean of every numeric result over `n` test episodes of an asynchronous world. */
export async function evaluateAsync(world, decide, master, n, over = {}) {
  /** @type {Record<string, number>} */
  const sum = {}
  for (let i = 0; i < n; i++) {
    const e = await world.run(testSeed(master, i), decide, over)
    for (const k in e) if (typeof e[k] === 'number' || typeof e[k] === 'boolean') sum[k] = (sum[k] || 0) + +e[k]
  }
  return Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, v / n]))
}

/** Evolution as in train(), for a world whose run() returns a promise. */
export async function trainAsync({
  world,
  seed,
  generations = 60,
  pop = 48,
  episodes = 8,
  sigma = 0.15,
  rate = 6,
  over = {},
  onGeneration,
}) {
  const r = rng(seed)
  let mean = startMean(world, r)
  const n = mean.length
  for (let g = 0; g < generations; g++) {
    const eps = Array.from({ length: episodes }, (_, i) => trainSeed(seed, g * episodes + i))
    const noise = []
    const fit = []
    for (let k = 0; k < pop / 2; k++) {
      const eps0 = new Float64Array(n)
      for (let i = 0; i < n; i++) eps0[i] = r.gauss()
      for (const sign of [1, -1]) {
        fit.push(
          await playAllAsync(
            world,
            mean.map((m, i) => m + sign * sigma * eps0[i]),
            eps,
            over,
          ),
        )
        noise.push(eps0.map((x) => x * sign))
      }
    }
    const step = weightedSum(rankShape(fit), noise, n)
    mean = mean.map((m, i) => m + (step[i] * sigma * rate) / fit.length)
    onGeneration?.(g, Math.max(...fit), fit.reduce((a, b) => a + b, 0) / fit.length)
  }
  return { weights: mean }
}

// ---- baselines for the decision world -------------------------------------------------------------------------------------------------------------

/** Today's behaviour: every step goes to the decision model. */
export const alwaysAsk = () => ACTIONS.indexOf('defer')

/** A sensible hand-written gate: carry on when nothing looks wrong, finish on evidence, ask the decision model about anything else. */
export function ruleGate(f) {
  const [progress, errStreak, repeats, , , , limited, toolErr, , , idle, evidence] = f
  if (evidence > 0.5 && progress > 0.88) return ACTIONS.indexOf('finish')
  if (limited > 0.5 && errStreak < 0.7) return ACTIONS.indexOf('wait')
  if (toolErr > 0.5 || errStreak > 0.4 || repeats > 0.4 || idle > 0.4) return ACTIONS.indexOf('defer')
  return ACTIONS.indexOf('continue')
}

// ---- baselines for the heartbeat world ------------------------------------------------------------------------------------------------------------

/** A beat at a fixed rhythm, whatever is going on. */
export const fixedBeat = (level) => () => level

/** A hand-written arousal rule: fast while working, slow just after, asleep once the quiet has gone on for about five minutes. */
export function ruleArousal(f) {
  const [working, sinceInput] = f
  if (working > 0.5) return PULSE_ACTIONS.indexOf('mid5')
  return sinceInput < Math.log(1 + 300) / 8 ? PULSE_ACTIONS.indexOf('slow30') : PULSE_ACTIONS.indexOf('asleep')
}
