// Paired statistics: two controllers play the identical scenarios, and the difference is reported with its interval, spread, effect size and bad tail.
import { rng } from '../rng.js'

export function stats(xs) {
  const n = xs.length
  const mean = xs.reduce((a, b) => a + b, 0) / n
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, n - 1))
  return { n, mean, sd, ci: (1.96 * sd) / Math.sqrt(n) }
}

export function quantile(xs, q) {
  const s = xs.toSorted((a, b) => a - b)
  const i = (s.length - 1) * q
  const lo = Math.floor(i)
  return s[lo] + (s[Math.min(s.length - 1, lo + 1)] - s[lo]) * (i - lo)
}

/** The percentile bootstrap interval (95%) of a statistic, with a seeded generator so the interval is reproducible. */
export function bootstrap(xs, statistic, { resamples = 400, seed = 1 } = {}) {
  const r = rng(seed)
  const out = Array.from({ length: resamples }, () =>
    statistic(Array.from({ length: xs.length }, () => xs[r.int(xs.length)])),
  )
  return { lo: quantile(out, 0.025), hi: quantile(out, 0.975) }
}

const dz = (xs) => {
  const s = stats(xs)
  return s.sd > 0 ? s.mean / s.sd : 0
}

/** Mean paired difference a - b with its 95% interval, spread, Cohen's d (paired) with a bootstrap interval, wins and losses, and the mean of the worst tenth. */
export function paired(a, b, seed = 1) {
  const d = a.map((x, i) => x - b[i])
  const s = stats(d)
  const ci = bootstrap(d, dz, { seed })
  const worst = d.toSorted((x, y) => x - y).slice(0, Math.max(1, Math.floor(d.length / 10)))
  return {
    n: d.length,
    mean: s.mean,
    ci: s.ci,
    lo: s.mean - s.ci,
    hi: s.mean + s.ci,
    sd: s.sd,
    dz: dz(d),
    dzLo: ci.lo,
    dzHi: ci.hi,
    wins: d.filter((x) => x > 0).length / d.length,
    losses: d.filter((x) => x < 0).length / d.length,
    worstTenth: worst.reduce((x, y) => x + y, 0) / worst.length,
  }
}
