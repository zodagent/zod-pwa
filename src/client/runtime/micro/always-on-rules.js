// Hand-written players of the always-on game. `SIMPLE` is the reference controller (what a careful engineer writes first); `tuneRules` searches the
// thresholds of the same rule family on training seeds to make the strongest hand-written expert, the bar a learned policy has to clear to be called better.

import { F2, runAlwaysOn } from './always-on.js'
import { A } from './game.js'
import { rng, subSeed } from './rng.js'

/**
 * Rule parameters. Alert strength below `lo` is dismissed, at or above `hi` accepted, between the two sent to the decision model when `triage` is on.
 * `qIdle` and `uIdle` tidy the context in idle time (0 and 2: never). `rescue` asks the large model to finish a task with that many ticks left;
 * `urgent` skips the retry and changes strategy at once with that many ticks left (0: never).
 */
export const SIMPLE = { lo: 0.5, hi: 0.5, triage: false, qIdle: 0, uIdle: 2, rescue: 0, urgent: 0 }

/** The rules for a task in hand: the v1 reference controller plus two time-pressure moves. */
function working(f, legal, p) {
  const ticks = f[F2.timeLeft] * 30
  const pick = (name) => (legal[A[name]] ? A[name] : A.wait)
  if (f[F2.errStreak] > 0) {
    const fast = p.urgent > 0 && ticks < p.urgent
    return f[F2.retries] < 0.5 && !fast ? pick('retry') : pick('change_strategy')
  }
  if (f[F2.verified] > 0.5) return A.finish
  if (f[F2.planNeeded] > 0.5) return legal[A.call_llm] ? A.call_llm : A.wait
  if (f[F2.skillReady] > 0.5) return pick('invoke_skill')
  if (f[F2.ctxUtil] > 0.9) return pick('compress')
  if (f[F2.ctxQuality] < 0.45) return pick('retrieve')
  if (f[F2.pendingSub] > 0 && legal[A.spawn_subagent]) return A.spawn_subagent
  if (f[F2.workLeft] <= 0) return A.verify
  const idleSubs = f[F2.activeSub] === 0 && f[F2.pendingSub] === 0
  if (p.rescue > 0 && ticks < p.rescue && idleSubs && legal[A.call_llm]) return A.call_llm
  if (f[F2.activeSub] > 0 && f[F2.pendingSub] === 0) return A.wait
  return A.continue
}

/** The rules with nothing in hand: deal with an alert (accept, dismiss, or ask) or tidy up while it is quiet. */
function idle(f, legal, p) {
  if (f[F2.queue] > 0) {
    const verdict = f[F2.verdict]
    if (verdict > 0) return A.continue
    if (verdict < 0) return A.finish
    const a = f[F2.alert]
    if (a >= p.hi) return A.continue
    if (a < p.lo) return A.finish
    if (p.triage && legal[A.call_decision]) return A.call_decision
    return a >= 0.5 ? A.continue : A.finish
  }
  if (f[F2.ctxQuality] < p.qIdle && legal[A.retrieve]) return A.retrieve
  if (f[F2.ctxUtil] > p.uIdle && legal[A.compress]) return A.compress
  return A.wait
}

/** A decide() from rule parameters. */
export const makeRules = (p) => (f, info) => (f[F2.hasTask] > 0.5 ? working(f, info.legal, p) : idle(f, info.legal, p))

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length

/** Mean reward of a rule set over the given seeds. */
export const rulesScore = (p, seeds, over = {}) => mean(seeds.map((s) => runAlwaysOn(s, makeRules(p), over).reward))

/** A random rule set from the family. */
function randomRules(r) {
  const lo = 0.15 + r.next() * 0.4
  return {
    lo,
    hi: lo + r.next() * 0.45,
    triage: true,
    qIdle: r.chance(0.3) ? 0 : 0.5 + r.next() * 0.45,
    uIdle: r.chance(0.3) ? 2 : 0.3 + r.next() * 0.6,
    rescue: r.chance(0.3) ? 0 : 3 + r.int(12),
    urgent: r.chance(0.3) ? 0 : 3 + r.int(14),
  }
}

/**
 * Random search for the strongest hand-written expert: score `tries` random rule sets (and the simple one) on even training seeds, keep the best.
 * @param {{ seed?: number, tries?: number, episodes?: number }} [o]
 */
export function tuneRules({ seed = 5, tries = 300, episodes = 60 } = {}) {
  const r = rng(seed)
  const seeds = Array.from({ length: episodes }, (_, i) => (subSeed(seed, i) & ~1) >>> 0)
  let best = { ...SIMPLE }
  let bestScore = rulesScore(best, seeds)
  for (let k = 0; k < tries; k++) {
    const p = randomRules(r)
    const sc = rulesScore(p, seeds)
    if (sc > bestScore) [best, bestScore] = [p, sc]
  }
  return { params: best, score: bestScore }
}
