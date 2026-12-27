// Scenario generator and curriculum for the strategy game. Eight levels add one difficulty at a time; every scenario is a plain object made from a seed, so any
// episode can be rebuilt exactly. Scenarios are split by seed (seed mod 3: train, validation, test), and the generator refuses a seed that does not belong to the
// split asked for, so a test scenario can never be trained on by accident. The 'shift' split draws its parameters from outside the training ranges (dearer large
// model, more outages, different mixes, flipped agent reliabilities): the check that a policy generalises instead of memorising.
import { rng } from '../rng.js'
import { KINDS } from './sim.js'

/** @typedef {{ level: number, split: string, T: number, tokens: number, initial: string[], arrivals: { at: number, kind: string }[], agents: number[], ops: string[], dependencies: boolean, costScale: number, deadlineScale: number, outageRate: number, wrongRate: number, changeRate: number, drain: number }} Scenario */

export const SPLITS = ['train', 'val', 'test']
export const splitOf = (seed) => SPLITS[seed % 3]

const CORE = ['execute', 'verify', 'finish', 'wait']
const CHOICE = [...CORE, 'explore', 'use_llm', 'use_jev']
const SURVIVAL = [...CHOICE, 'recover', 'abandon']
const TEAM = [...SURVIVAL, 'delegate', 'consolidate']
const FULL = [...TEAM, 'skill', 'memory']

export const LEVEL_NAMES = [
  'survival and efficiency',
  'which resource',
  'failure recovery',
  'several objectives',
  'delegation',
  'long-running',
  'contested',
  'unseen',
]

const pick = (r, xs) => xs[r.int(xs.length)]
const between = (r, lo, hi) => lo + r.next() * (hi - lo)

/** Level-by-level base settings. Later levels keep everything the earlier ones introduced. */
function base(level, r) {
  const t = {
    T: 30,
    tokens: 5,
    palette: ['routine'],
    n: 1,
    ops: CORE,
    deps: false,
    outage: 0,
    wrong: 0,
    change: 0,
    agents: [],
    more: 0,
    drain: 0,
  }
  if (level >= 2) Object.assign(t, { T: 40, tokens: 8, palette: ['routine', 'semantic', 'ambiguous'], ops: CHOICE })
  if (level >= 3)
    Object.assign(t, {
      T: 50,
      palette: [...t.palette, 'impossible'],
      ops: SURVIVAL,
      outage: between(r, 0.02, 0.07),
      wrong: between(r, 0, 0.08),
    })
  if (level >= 4) Object.assign(t, { T: 70, tokens: 14, n: 3, deps: true })
  if (level >= 5)
    Object.assign(t, {
      T: 80,
      tokens: 16,
      palette: [...t.palette, 'delegable'],
      ops: TEAM,
      agents: r.chance(0.5) ? [0.55, 0.9] : [0.9, 0.55],
    })
  if (level >= 6) Object.assign(t, { T: 160, tokens: 28, n: 2, ops: FULL, change: 0.015, more: 6 })
  if (level >= 7) Object.assign(t, { tokens: 22, drain: 0.02, outage: t.outage * 1.5 })
  return t
}

/** The recurring few kinds of a long-running scenario (so skills and memory can pay off), semantic work most often. */
function recurring(r) {
  const rest = KINDS.filter((k) => k !== 'semantic' && k !== 'impossible')
  return ['semantic', pick(r, rest), pick(r, rest)]
}

/**
 * @param {number} level 1..8
 * @param {number} seed an integer; its residue mod 3 must match the split
 * @param {'train' | 'val' | 'test' | 'shift'} [split]
 * @returns {Scenario}
 */
export function scenario(level, seed, split = 'train') {
  if (!(level >= 1 && level <= 8)) throw new Error(`level ${level} out of range`)
  if (!Number.isInteger(seed) || seed < 0) throw new Error('seed must be a non-negative integer')
  if (split !== 'shift' && splitOf(seed) !== split)
    throw new Error(`seed ${seed} belongs to the ${splitOf(seed)} split, not ${split}`)
  const r = rng(Math.imul(seed + 1, 0x2545f491) ^ (level * 0x9e3779b1))
  const shift = split === 'shift' || level === 8
  const b = base(shift ? 7 : level, r)
  const palette = level >= 6 || shift ? recurring(r) : b.palette
  const costScale = shift ? between(r, 1.6, 2.2) : between(r, 0.8, 1.2)
  const initial = Array.from({ length: b.n }, () => pick(r, palette))
  const arrivals = []
  for (let i = 0, at = 0; i < b.more; i++) {
    at += 4 + r.int(14)
    arrivals.push({ at, kind: pick(r, [...palette, palette[0]]) })
  }
  const agents = shift ? b.agents.map((x) => 1.45 - x - 0.1).map((x) => Math.max(0.3, Math.min(0.95, x))) : b.agents
  return {
    level,
    split,
    T: b.T,
    tokens: b.tokens * between(r, 0.9, 1.1),
    initial,
    arrivals,
    agents,
    ops: b.ops,
    dependencies: b.deps,
    costScale,
    deadlineScale: shift ? 0.8 : 1,
    outageRate: shift ? between(r, 0.12, 0.2) : b.outage,
    wrongRate: shift ? between(r, 0.12, 0.18) : b.wrong,
    changeRate: shift ? 0.03 : b.change,
    drain: b.drain,
  }
}

/** The seeds of a split: `n` of them for a stream `base`, always in the split's residue class. */
export const seedsOf = (split, n, base = 0) =>
  Array.from({ length: n }, (_, i) => (base + i) * 3 + Math.max(0, SPLITS.indexOf(split)))
