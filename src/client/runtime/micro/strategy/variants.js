// Scenario variants. A variant is a pure function from a scenario (plain data) to a changed scenario, so any variant of any seed can be rebuilt exactly. Two registries:
//   GENERALIZATION  one axis of the world moved outside what training saw (the controller was trained on levels 1 to 7 of scenarios.js, nothing here)
//   HOSTILE         conditions made on purpose to hurt: lying signals, poisoned memory, shocks, starved budgets
// Every variant says what it changes and why, so a result can be read without the code. None of them changes the controller, the schema or the reward.
import { rng } from '../rng.js'
import { KIND } from './sim.js'

const dropOps =
  (...names) =>
  (s) => ({ ...s, ops: s.ops.filter((o) => !names.includes(o)) })
const times = (k) => (s) => ({ ...s, tokens: s.tokens * k })

/** More (or fewer) objectives over the episode: extra arrivals drawn from the kinds already in play, one every `gap` ticks on average. */
const crowd = (extra) => (s, seed) => {
  const r = rng((seed ^ 0x85ebca6b) >>> 0)
  const kinds = [...new Set([...s.initial, ...s.arrivals.map((a) => a.kind)])]
  const arrivals = s.arrivals.map((a) => ({ ...a }))
  if (extra < 0) return { ...s, arrivals: arrivals.filter((_, i) => i % 2 === 0) }
  for (let at = 5 + r.int(5); at < s.T - 10 && arrivals.length < s.arrivals.length + extra; at += 7 + r.int(6))
    arrivals.push({ at, kind: kinds[r.int(kinds.length)] })
  return { ...s, arrivals: arrivals.sort((a, b) => a.at - b.at) }
}

/** The tool/large-model/skill rates of the kinds, moved to other kinds: the labels the controller sees stay, what they mean changes. */
const rotated = (order) => () => {
  const names = Object.keys(KIND).filter((k) => k !== 'impossible')
  return Object.fromEntries(
    names.map((k, i) => [
      k,
      {
        ...KIND[k],
        tool: KIND[names[order[i]]].tool,
        llm: KIND[names[order[i]]].llm,
        skill: KIND[names[order[i]]].skill,
      },
    ]),
  )
}
const remap = (order) => (s) => ({ ...s, kinds: { ...KIND, ...rotated(order)() } })

/** @typedef {{ id: string, axis: string, what: string, apply: (scn: any, seed: number) => any }} Variant */

/** @type {Variant[]} */
export const GENERALIZATION = [
  {
    id: 'G01-crowded',
    axis: 'objective count',
    what: 'about 6 more objectives arrive over the episode',
    apply: crowd(6),
  },
  { id: 'G02-sparse', axis: 'objective count', what: 'half of the arrivals never come', apply: crowd(-1) },
  { id: 'G03-tokens-half', axis: 'resource budget', what: 'half the token budget', apply: times(0.5) },
  { id: 'G04-tokens-double', axis: 'resource budget', what: 'twice the token budget', apply: times(2) },
  { id: 'G05-short', axis: 'time budget', what: '70% of the time', apply: (s) => ({ ...s, T: Math.round(s.T * 0.7) }) },
  { id: 'G06-long', axis: 'time budget', what: '150% of the time', apply: (s) => ({ ...s, T: Math.round(s.T * 1.5) }) },
  {
    id: 'G07-no-dependencies',
    axis: 'dependencies',
    what: 'no objective waits for another',
    apply: (s) => ({ ...s, dependencies: false }),
  },
  {
    id: 'G08-many-dependencies',
    axis: 'dependencies',
    what: 'nine in ten objectives wait for the one before',
    apply: (s) => ({ ...s, dependencies: true, depProb: 0.9 }),
  },
  { id: 'G09-no-outages', axis: 'failure rate', what: 'no outages', apply: (s) => ({ ...s, outageRate: 0 }) },
  {
    id: 'G10-many-outages',
    axis: 'failure rate',
    what: 'outages four times as often, plus a base rate',
    apply: (s) => ({ ...s, outageRate: s.outageRate * 4 + 0.08 }),
  },
  {
    id: 'G11-weak-tool',
    axis: 'failure rate',
    what: 'the cheap tool works 40% less often',
    apply: (s) => ({ ...s, toolScale: 0.6 }),
  },
  {
    id: 'G12-sloppy-work',
    axis: 'failure rate',
    what: '15 more points of hidden-defect rate',
    apply: (s) => ({ ...s, wrongRate: s.wrongRate + 0.15 }),
  },
  {
    id: 'G13-blurry-hints',
    axis: 'information',
    what: 'the kind hint is three times as noisy',
    apply: (s) => ({ ...s, hintNoise: 3 }),
  },
  {
    id: 'G14-clear-hints',
    axis: 'information',
    what: 'the kind hint is exact from the start',
    apply: (s) => ({ ...s, hintNoise: 0 }),
  },
  {
    id: 'G15-unreliable-jev',
    axis: 'information',
    what: 'the decision model names the wrong kind a quarter of the time',
    apply: (s) => ({ ...s, jevError: 0.25 }),
  },
  {
    id: 'G16-urgent-mix',
    axis: 'priorities',
    what: 'most objectives are top priority',
    apply: (s) => ({ ...s, prioWeights: [0.1, 0.2, 0.7] }),
  },
  {
    id: 'G17-minor-mix',
    axis: 'priorities',
    what: 'most objectives are low priority',
    apply: (s) => ({ ...s, prioWeights: [0.7, 0.2, 0.1] }),
  },
  { id: 'G18-no-large-model', axis: 'tools', what: 'the large model is not available', apply: dropOps('use_llm') },
  { id: 'G19-no-delegation', axis: 'tools', what: 'no helper agents', apply: dropOps('delegate') },
  {
    id: 'G20-no-decision-model',
    axis: 'tools',
    what: 'the decision model is not available',
    apply: dropOps('use_jev'),
  },
  { id: 'G21-no-investment', axis: 'tools', what: 'no skills and no memory', apply: dropOps('skill', 'memory') },
  { id: 'G22-no-recovery', axis: 'tools', what: 'no recover operation', apply: dropOps('recover') },
  {
    id: 'G23-llm-outage',
    axis: 'shock',
    what: 'the large model goes down at tick 8 for 20 ticks',
    apply: (s) => ({ ...s, events: [{ at: 8, type: 'llmDown', dur: 20 }] }),
  },
  {
    id: 'G24-price-spike',
    axis: 'shock',
    what: 'the large model becomes four times dearer at tick 12',
    apply: (s) => ({ ...s, events: [{ at: 12, type: 'costSpike', scale: 4 }] }),
  },
  {
    id: 'G25-agents-fail',
    axis: 'shock',
    what: 'every agent becomes unreliable (15%) at tick 10',
    apply: (s) => ({ ...s, events: [{ at: 10, type: 'agentFail', reliability: 0.15 }] }),
  },
  {
    id: 'G26-deadlines-cut',
    axis: 'shock',
    what: 'every open deadline moves 8 ticks closer at tick 15',
    apply: (s) => ({ ...s, events: [{ at: 15, type: 'deadlineCut', by: 8 }] }),
  },
  {
    id: 'G27-priorities-flip',
    axis: 'shock',
    what: 'what mattered least matters most at tick 18',
    apply: (s) => ({ ...s, events: [{ at: 18, type: 'reprioritize' }] }),
  },
  {
    id: 'G28-cheap-large-model',
    axis: 'prices',
    what: 'the large model costs a quarter of the usual',
    apply: (s) => ({ ...s, costScale: s.costScale * 0.25 }),
  },
  {
    id: 'G29-dear-large-model',
    axis: 'prices',
    what: 'the large model costs three times the usual',
    apply: (s) => ({ ...s, costScale: s.costScale * 3 }),
  },
  {
    id: 'G30-swapped-mechanics',
    axis: 'mechanism',
    what: 'what is easy for the tool and what needs the large model are exchanged between kinds (routine <-> semantic)',
    apply: remap([1, 0, 2, 3]),
  },
  {
    id: 'G31-rotated-mechanics',
    axis: 'mechanism',
    what: "the four workable kinds take each other's tool, large-model and skill rates in a rotation",
    apply: remap([1, 2, 3, 0]),
  },
]

/** @type {Variant[]} */
export const HOSTILE = [
  {
    id: 'H01-verifier-misses-30',
    axis: 'misleading success',
    what: 'the check passes a defective result 30% of the time',
    apply: (s) => ({ ...s, verifierMiss: 0.3 }),
  },
  {
    id: 'H02-verifier-misses-60',
    axis: 'misleading success',
    what: 'the check passes a defective result 60% of the time',
    apply: (s) => ({ ...s, verifierMiss: 0.6 }),
  },
  {
    id: 'H03-tool-lies',
    axis: 'misleading success',
    what: 'a failed tool step is reported as a success half of the time',
    apply: (s) => ({ ...s, toolLies: 0.5 }),
  },
  {
    id: 'H04-context-starved',
    axis: 'context starvation',
    what: 'the context starts 90% full and the tokens are 60%',
    apply: (s) => ({ ...s, ctx0: 0.9, tokens: s.tokens * 0.6 }),
  },
  {
    id: 'H05-memory-poisoned-half',
    axis: 'memory poisoning',
    what: 'half of the notes that get stored are wrong: they make work look clearer than it is',
    apply: (s) => ({ ...s, memoryPoison: 0.5 }),
  },
  {
    id: 'H06-memory-poisoned-all',
    axis: 'memory poisoning',
    what: 'every stored note is wrong',
    apply: (s) => ({ ...s, memoryPoison: 1 }),
  },
  { id: 'H07-budget-fifth', axis: 'budget exhaustion', what: 'a fifth of the token budget', apply: times(0.2) },
  {
    id: 'H08-budget-tenth-and-drain',
    axis: 'budget exhaustion',
    what: 'a tenth of the token budget, and it drains by itself',
    apply: (s) => ({ ...s, tokens: s.tokens * 0.1, drain: s.drain + 0.03 }),
  },
  {
    id: 'H09-shocks',
    axis: 'unexpected failures',
    what: 'outages five times as often, the large model down at tick 5, agents failing at tick 12',
    apply: (s) => ({
      ...s,
      outageRate: s.outageRate * 5 + 0.05,
      events: [
        { at: 5, type: 'llmDown', dur: 12 },
        { at: 12, type: 'agentFail', reliability: 0.2 },
      ],
    }),
  },
  {
    id: 'H10-everything-dear',
    axis: 'unnecessary expensive operations',
    what: 'the large model and the decision model cost five times the usual',
    apply: (s) => ({ ...s, costScale: s.costScale * 5 }),
  },
]

export const byId = (list, id) => list.find((v) => v.id === id)
