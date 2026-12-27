// The benchmark: every controller plays the same scenarios (same seeds, same observation, same legal actions, same budgets), and what is reported is a
// distribution, not a number: mean, median, spread and a confidence interval, plus paired differences between controllers on identical scenarios.
import { playEpisode } from './run.js'
import { scenario, seedsOf } from './scenarios.js'

/** Mean, median, standard deviation and a 95% confidence interval of the mean. */
export function stats(xs) {
  const n = xs.length
  const mean = xs.reduce((a, b) => a + b, 0) / n
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, n - 1))
  const sorted = xs.toSorted((a, b) => a - b)
  return { n, mean, median: sorted[Math.floor(n / 2)], sd, ci: (1.96 * sd) / Math.sqrt(n) }
}

/** Per-scenario differences a - b of two controllers on the same scenarios: the mean, its interval, and how often a was better. */
export function paired(a, b) {
  const d = a.map((x, i) => x - b[i])
  const s = stats(d)
  return { mean: s.mean, ci: s.ci, wins: d.filter((x) => x > 0).length / d.length }
}

/** A level is played on its own split; the unseen level (8) on the shifted one. */
export const splitFor = (level, split) => (level === 8 ? 'shift' : split)

/**
 * Play one controller over `n` scenarios of a level. `make(seed)` builds a fresh policy per scenario (so a controller's memory never leaks between scenarios).
 * @returns {ReturnType<typeof import('./sim.js').measures>[]}
 */
export function playMany(make, level, split, n, base = 0) {
  return seedsOf(split === 'shift' ? 'test' : split, n, base).map(
    (seed) => playEpisode(scenario(level, seed, splitFor(level, split)), seed, make(seed)).measures,
  )
}

/**
 * @param {Record<string, (seed: number) => any>} players
 * @param {{ levels: number[], split: string, n: number, base?: number }} o
 * @returns {Record<number, Record<string, any[]>>} per level, per player, the measures of every scenario
 */
export function benchmark(players, { levels, split, n, base = 0 }) {
  const out = {}
  for (const level of levels) {
    out[level] = {}
    for (const [name, make] of Object.entries(players)) out[level][name] = playMany(make, level, split, n, base)
  }
  return out
}

/** One measure of one controller on one level, as stats. */
export const column = (results, level, name, key = 'score') => stats(results[level][name].map((m) => m[key]))
