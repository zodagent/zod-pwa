// The ten levels and the scenario generator. A level changes the ENVIRONMENT, never the senses: the controller's protocol is the same on every level, and an operation the
// level does not offer is simply not legal. Levels are cumulative up to level 8 (the last one trained on); level 9 is the adversarial world and level 10 a mixture of
// everything at intensities outside the training ranges: neither is ever trained on. Scenarios are plain objects made from a seed, split by seed mod 3 (train, validation,
// test); the generator refuses a seed that does not belong to the split asked for.
import { rng } from '../rng.js'
import { NO_FAULTS } from './faults.js'
import { KINDS } from './machines.js'
import { CLASSES } from './protocol.js'

export const SPLITS = ['train', 'val', 'test']
export const splitOf = (seed) => SPLITS[seed % 3]
export const seedsOf = (split, n, base = 0) =>
  Array.from({ length: n }, (_, i) => (base + i) * 3 + Math.max(0, SPLITS.indexOf(split)))

export const LEVEL_NAMES = [
  'survival and resources',
  'competing objectives',
  'delayed consequences',
  'partial observability',
  'changing conditions',
  'resource scarcity',
  'failure recovery',
  'long horizon',
  'adversarial',
  'unseen combinations',
]
const BASE_OPS = ['wait', 'tool', 'fast', 'finish', 'stop']
const ADD = [
  [],
  ['strong', 'verify'],
  ['agent', 'recover', 'compact'],
  ['ask_person', 'decompose'],
  ['learn_skill', 'cache_store', 'cache_reuse'],
  ['routine'],
  [],
  [],
  [],
  [],
]

/** What a level switches on (everything below it stays on). Numbers are intensities. */
function levelSpec(level) {
  const on = (k) => level >= k
  /** the value of the highest rung the level has reached; `rungs` run from the highest level down */
  const by = (rungs, otherwise) => rungs.find(([k]) => on(k))?.[1] ?? otherwise
  return {
    T: by(
      [
        [8, 300],
        [3, 60],
        [2, 40],
      ],
      30,
    ),
    tokens: by(
      [
        [6, 7],
        [3, 12],
        [2, 8],
      ],
      6,
    ),
    quota: by([[6, 3]], 6),
    initial: by([[2, 3]], 1),
    arrivals: by(
      [
        [8, 28],
        [5, 5],
        [3, 2],
      ],
      0,
    ),
    kinds: by(
      [
        [4, [0, 1, 2, 3, 4]],
        [3, [0, 1, 2, 3]],
        [2, [0, 1]],
      ],
      [0],
    ),
    agents: [0.9, 0.55],
    outage: by(
      [
        [7, 0.07],
        [5, 0.03],
        [3, 0.015],
      ],
      0,
    ),
    wrongRate: by([[3, 0.05]], 0),
    tagInfo: by([[4, 0.6]], 0.9),
    partial: on(4),
    drift: by([[5, 0.06]], 0),
    typeShift: on(5),
    drain: by([[6, 0.012]], 0),
    repeat: by([[5, 0.45]], 0.15),
    depProb: by([[3, 0.25]], 0),
    faults: {
      ...NO_FAULTS,
      spurious: by(
        [
          [9, 0.1],
          [7, 0.05],
        ],
        0,
      ),
      delay: by(
        [
          [9, 0.2],
          [7, 0.1],
        ],
        0,
      ),
      restart: by([[7, 0.015]], 0),
      ...(on(9) ? { lieProgress: 0.12, vanish: 0.02, valueChange: 0.05, depChange: 0.03, exhaustAt: -1 } : {}),
    },
  }
}

/** Level 10: a random mixture of every difficulty, some beyond anything a trained level had. */
function mixture(r) {
  const g = levelSpec(8)
  const k = () => 0.5 + r.next() * 1.5
  return {
    ...g,
    T: 80 + r.int(240),
    tokens: g.tokens * (0.45 + r.next() * 0.9),
    quota: 1 + r.int(5),
    arrivals: 4 + r.int(30),
    outage: 0.02 + r.next() * 0.12,
    drift: r.next() * 0.15,
    tagInfo: 0.25 + r.next() * 0.65,
    agents: [0.3 + r.next() * 0.65, 0.3 + r.next() * 0.65],
    wrongRate: r.next() * 0.15,
    partial: r.chance(0.7),
    drain: r.next() * 0.03,
    repeat: r.next() * 0.6,
    depProb: r.next() * 0.5,
    faults: {
      ...NO_FAULTS,
      spurious: r.next() * 0.12,
      delay: r.next() * 0.25,
      restart: r.next() * 0.04,
      lieProgress: r.chance(0.5) ? 0.1 * k() : 0,
      vanish: r.next() * 0.03,
      valueChange: r.next() * 0.06,
      depChange: r.next() * 0.04,
      exhaustAt: r.chance(0.3) ? 20 + r.int(100) : -1,
    },
  }
}

/** Task templates of an episode: each has a hidden kind, an observable class (right with probability `tagInfo`, else random: the class-to-kind mapping is a fresh secret every episode) and an observable repeat key. */
function templates(r, sp) {
  const mapping = [0, 1, 2, 3].sort(() => r.next() - 0.5) // class c holds kind mapping[c]
  return Array.from({ length: 6 }, (_, key) => {
    const type = sp.kinds[r.int(sp.kinds.length)]
    const right = type < 4 && r.chance(sp.tagInfo)
    const cls = right ? mapping.indexOf(type) : r.int(CLASSES)
    const work = type === 3 ? 3 : 1
    return { type, cls, key, scale: Math.max(0, Math.min(1, 0.2 + 0.3 * (work - 1) + 0.12 * r.gauss())) }
  })
}

/**
 * @param {number} level 1..10
 * @param {number} seed an integer; its residue mod 3 must match the split
 * @param {'train' | 'val' | 'test'} [split]
 */
export function scenario(level, seed, split = 'train') {
  if (!(level >= 1 && level <= 10)) throw new Error(`level ${level} out of range`)
  if (!Number.isInteger(seed) || seed < 0) throw new Error('seed must be a non-negative integer')
  if (splitOf(seed) !== split) throw new Error(`seed ${seed} belongs to the ${splitOf(seed)} split, not ${split}`)
  const r = rng(Math.imul(seed + 1, 0x2545f491) ^ (level * 0x9e3779b1))
  const sp = level === 10 ? mixture(r) : levelSpec(level)
  const { initial, arrivals } = tasksOf(r, sp)
  return {
    level,
    split,
    T: sp.T,
    tokens: sp.tokens,
    quota: sp.quota,
    initial,
    arrivals,
    agentsRel: sp.agents,
    ops: opsOf(level),
    price: { fast: 1, strong: 1, agent: 1 },
    outage: { tool: sp.outage, fast: sp.outage * 0.5, strong: sp.outage * 0.7 },
    toolScale: 1,
    wrongRate: sp.wrongRate,
    drain: sp.drain,
    drift: sp.drift,
    depProb: sp.depProb,
    haveValue: !(sp.partial && r.chance(0.5)),
    haveScale: true,
    haveProgress: !(sp.partial && r.chance(0.3)),
    havePrice: !(sp.partial && r.chance(0.3)),
    scaleNoise: sp.partial ? 0.25 : 0.08,
    progNoise: sp.partial ? 0.12 : 0,
    faults: sp.faults,
  }
}

/** The tasks of an episode: those open at the start and those that arrive, in order. */
function tasksOf(r, sp) {
  const tpl = templates(r, sp)
  const seenKeys = []
  const draw = (at) => {
    const t = seenKeys.length && r.chance(sp.repeat) ? tpl[seenKeys[r.int(seenKeys.length)]] : tpl[r.int(tpl.length)]
    if (!seenKeys.includes(t.key)) seenKeys.push(t.key)
    return { ...t, value: 1 + r.int(3), deadlineIn: Math.round(14 + r.next() * 18) + (sp.T > 100 ? 14 : 0), at }
  }
  const initial = Array.from({ length: sp.initial }, () => draw(0))
  const arrivals = []
  for (let i = 0, at = 0; i < sp.arrivals; i++) {
    at += Math.max(1, Math.round(((sp.T * 0.8) / Math.max(1, sp.arrivals)) * (0.4 + r.next() * 1.2)))
    const spec = draw(at)
    // changing conditions: later arrivals follow a different mix of kinds
    if (sp.typeShift && at > sp.T / 2 && r.chance(0.5)) spec.type = sp.kinds[r.int(sp.kinds.length)]
    arrivals.push(spec)
  }
  return { initial, arrivals }
}

/** The orders a level offers: the base set, plus what each level up to 8 adds; the adversarial levels offer everything. */
function opsOf(level) {
  const ops = new Set(BASE_OPS)
  for (let l = 1; l <= Math.min(level, 8); l++) for (const o of ADD[l - 1]) ops.add(o)
  if (level >= 9) for (const o of ADD.flat()) ops.add(o)
  return [...ops]
}

export { KINDS }
