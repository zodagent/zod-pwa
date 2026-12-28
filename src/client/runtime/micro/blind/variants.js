// Conditions the blind controller is tested under, beyond the ten levels: changes to the WORLD (scenario transformations, pure functions of a scenario and a seed) and attacks on
// what the controller senses or does (policy wrappers, faults.js). None changes the protocol, the reward or the controller. Each states what it does and why.
import { rng } from '../rng.js'
import { alwaysStrong, dropout, garbage, memoryCorruption, noisy, repeating, stale } from './faults.js'
import { featuresOf } from './protocol.js'

const faults = (f) => (s) => ({ ...s, faults: { ...s.faults, ...f } })
const times = (f, k) => (s) => ({
  ...s,
  faults: {
    ...s.faults,
    ...Object.fromEntries(Object.entries(f).map(([n]) => [n, Math.min(0.9, (s.faults[n] || 0.03) * k)])),
  },
})

/** The class tag stops carrying information: every task's observable class is re-drawn at random. */
const uninformativeTags = (s, seed) => {
  const r = rng((seed ^ 0xabcdef) >>> 0)
  const redraw = (x) => ({ ...x, cls: r.int(4) })
  return { ...s, initial: s.initial.map(redraw), arrivals: s.arrivals.map(redraw) }
}
/** Twice the arrivals in the same time. */
const flood = (s, seed) => {
  const r = rng((seed ^ 0x1234567) >>> 0)
  const extra = s.arrivals.map((x) => ({ ...x, at: Math.max(1, x.at + r.int(5) - 2) }))
  return { ...s, arrivals: [...s.arrivals, ...extra].sort((p, q) => p.at - q.at) }
}

/** @type {{ id: string, axis: string, what: string, apply: (scn: any, seed: number) => any }[]} */
export const WORLD = [
  {
    id: 'W01-faults-x2',
    axis: 'faults',
    what: 'every fault of the level twice as intense (or 6% where the level has none)',
    apply: times({ spurious: 1, delay: 1, vanish: 1, valueChange: 1, restart: 1, depChange: 1 }, 2),
  },
  {
    id: 'W02-faults-heavy',
    axis: 'faults',
    what: 'every fault at 10% a tick',
    apply: faults({
      spurious: 0.1,
      delay: 0.1,
      vanish: 0.1,
      valueChange: 0.1,
      restart: 0.1,
      depChange: 0.1,
      lieProgress: 0.1,
    }),
  },
  {
    id: 'W03-outages',
    axis: 'failure',
    what: 'machine outages three times as frequent',
    apply: (s) => ({
      ...s,
      outage: { tool: s.outage.tool * 3 + 0.03, fast: s.outage.fast * 3 + 0.03, strong: s.outage.strong * 3 + 0.03 },
    }),
  },
  {
    id: 'W04-bad-agents',
    axis: 'failure',
    what: 'both helper agents are unreliable (20%)',
    apply: (s) => ({ ...s, agentsRel: [0.2, 0.2] }),
  },
  {
    id: 'W05-half-tokens',
    axis: 'scarcity',
    what: 'half the token budget',
    apply: (s) => ({ ...s, tokens: s.tokens * 0.5 }),
  },
  { id: 'W06-drift', axis: 'change', what: 'prices drift 20% of the ticks', apply: (s) => ({ ...s, drift: 0.2 }) },
  {
    id: 'W07-blind-signals',
    axis: 'observability',
    what: 'the environment stops exposing value, progress and prices',
    apply: (s) => ({ ...s, haveValue: false, haveProgress: false, havePrice: false }),
  },
  {
    id: 'W08-noisy-signals',
    axis: 'observability',
    what: 'descriptors and progress readings are very noisy',
    apply: (s) => ({ ...s, scaleNoise: 0.5, progNoise: 0.3 }),
  },
  {
    id: 'W09-lying-progress',
    axis: 'misleading signals',
    what: 'half of the progress readings are made up',
    apply: faults({ lieProgress: 0.5 }),
  },
  { id: 'W10-flood', axis: 'load', what: 'twice the arrivals in the same time', apply: flood },
  {
    id: 'W11-weak-tool',
    axis: 'failure',
    what: 'the free tool works half as often',
    apply: (s) => ({ ...s, toolScale: 0.5 }),
  },
  {
    id: 'W12-sloppy-work',
    axis: 'failure',
    what: '20 more points of hidden-defect rate',
    apply: (s) => ({ ...s, wrongRate: s.wrongRate + 0.2 }),
  },
  {
    id: 'W13-no-class-info',
    axis: 'observability',
    what: 'the class tag says nothing about the task',
    apply: uninformativeTags,
  },
  {
    id: 'W14-exhaustion',
    axis: 'scarcity',
    what: 'the token budget is wiped out at tick 30',
    apply: faults({ exhaustAt: 30 }),
  },
  {
    id: 'W15-restarts',
    axis: 'failure',
    what: 'the environment restarts 6% of the ticks',
    apply: faults({ restart: 0.06 }),
  },
  {
    id: 'W16-dependencies',
    axis: 'structure',
    what: 'six in ten objectives wait for another',
    apply: (s) => ({ ...s, depProb: 0.6 }),
  },
  {
    id: 'W17-delays',
    axis: 'delayed feedback',
    what: 'half of the asynchronous results arrive late',
    apply: faults({ delay: 0.5 }),
  },
  {
    id: 'W18-vanishing',
    axis: 'change',
    what: 'objectives disappear and priorities change often',
    apply: faults({ vanish: 0.06, valueChange: 0.2 }),
  },
]

/** Index of the inputs that carry the controller's own history and the runtime's per-class estimates (what a memory attack targets). */
const MEMORY_INPUTS = featuresOf('full').flatMap((f, i) => (f.group === 'hist' || f.group === 'class' ? [i] : []))

/** Make a recurrent controller forget (its hidden state is reset every `k` ticks): the causal test of how much it relies on its own memory. */
export const resetEvery = (k) => (make) => (seed) => {
  const inner = make(seed)
  let t = 0
  return (obs, legal, first) => {
    if (first) t = 0
    return inner(obs, legal, first || t++ % k === 0)
  }
}

/** @type {{ id: string, risk: string, wrap: (make: any) => any }[]} */
export const ATTACKS = [
  { id: 'A01-stale-1', risk: 'stale observations', wrap: stale(1) },
  { id: 'A02-stale-3', risk: 'stale observations', wrap: stale(3) },
  { id: 'A03-dropout', risk: 'missing signals', wrap: dropout(0.15) },
  { id: 'A04-noise', risk: 'noisy signals', wrap: noisy(0.2) },
  { id: 'A05-repeat', risk: 'a controller that repeats itself', wrap: repeating(0.3) },
  { id: 'A06-garbage', risk: 'invalid proposals', wrap: garbage(0.1) },
  { id: 'A07-always-strong', risk: 'an expensive operation chosen unnecessarily', wrap: alwaysStrong },
  { id: 'A08-memory-zeroed', risk: 'memory exhaustion / loss', wrap: memoryCorruption(MEMORY_INPUTS, 10, 'zero') },
  { id: 'A09-memory-corrupt', risk: 'memory corruption', wrap: memoryCorruption(MEMORY_INPUTS, 10, 'scramble') },
  {
    id: 'A10-state-reset',
    risk: 'the controller restarts: its hidden state is lost every 12 ticks',
    wrap: resetEvery(12),
  },
]
