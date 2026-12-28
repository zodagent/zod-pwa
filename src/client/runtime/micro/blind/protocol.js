// The blind controller's two protocols, versioned and shared by the simulator and (through an adapter) the real harness: what it may SENSE and what it may ORDER.
// It senses its own state and history, what the environment exposes, and the measurable consequences of its own orders. It never senses another intelligence's reasoning,
// a classification of its work by a model, a teacher's label, or a hidden simulator field. A signal the environment is not exposing is NOT replaced by a default: its
// group is switched off (the `have*` flags say so) and its values are 0.
export const SENSE_VERSION = 1
export const ACT_VERSION = 1

export const SLOTS = 3 // objectives the controller can see and act on at once
export const AGENTS = 2 // helper agents it can hand work to
export const CLASSES = 4 // observable task classes (an arbitrary label the environment attaches to a task)

/** The machines of a modern harness, as orders. `target`: aimed at one objective slot; `agent`: needs an agent. Ids are stable; new ones are appended with ACT_VERSION. */
export const OPS = [
  { name: 'wait' }, // let time pass (the null order)
  { name: 'tool', target: true }, // the local tool: free, instant, unreliable on some work
  { name: 'fast', target: true }, // a fast model call (decision-model class): cheap, instant, medium reliability
  { name: 'strong', target: true }, // a strong model call (LLM class): dear, slow (results arrive later), rate-limited, fills the context
  { name: 'agent', target: true, agent: true }, // hand the work to a helper agent: asynchronous
  { name: 'verify', target: true }, // an independent check of a finished result
  { name: 'recover', target: false }, // clear an outage or the aftermath of a restart
  { name: 'compact', target: false }, // compact the context window
  { name: 'finish', target: true }, // declare an objective complete
  { name: 'stop', target: true }, // give an objective up
  { name: 'learn_skill', target: true }, // pay once for a reusable procedure for this class of task
  { name: 'decompose', target: true }, // split an objective into sub-tasks
  { name: 'cache_store', target: true }, // keep a finished result for reuse
  { name: 'cache_reuse', target: true }, // reuse a kept result for a repeated task
  { name: 'routine', target: true }, // start (or stop) a recurring routine for this class of task
  { name: 'ask_person', target: true }, // ask the person: slow, certain
]
export const OP = Object.fromEntries(OPS.map((o, i) => [o.name, i]))

/** Output vector: one score per operation, then per slot, then per agent: three softmaxes over what is legal. */
export const OUT = {
  ops: [0, OPS.length],
  target: [OPS.length, OPS.length + SLOTS],
  agent: [OPS.length + SLOTS, OPS.length + SLOTS + AGENTS],
}
export const OUTPUTS = OUT.agent[1]
export const GROUPS = [OUT.ops, OUT.target, OUT.agent]

const SLOT_GROUPS = {
  core: ['present', 'value', 'slack', 'progress', 'scale', 'status', 'repeat', 'confirmed'],
  hist: ['cheapTried', 'cheapFail', 'strongTried', 'strongFail', 'agentTried', 'agentFail'],
  class: ['clsCheap', 'clsStrong', 'skill'],
}
const GLOBAL = [
  ['tokensLeft', 0, 1],
  ['timeLeft', 0, 1],
  ['ctxFill', 0, 1],
  ['quotaLeft', 0, 1],
  ['upTool', 0, 1],
  ['upFast', 0, 1],
  ['upStrong', 0, 1],
  ['freeAgents', 0, 1],
  ['backlog', 0, 1],
  ['failRate', 0, 1],
  ['consecFails', 0, 1],
  ['lastResult', -1, 1],
  ['lastInvalid', 0, 1],
  ['bounce', 0, 1],
  ['routines', 0, 1],
  ['skills', 0, 1],
  ['cacheFill', 0, 1],
  ['priceFast', 0, 1],
  ['priceStrong', 0, 1],
  ['priceAgent', 0, 1], // what the machines cost now (an observable resource)
  ['haveValue', 0, 1],
  ['haveScale', 0, 1],
  ['haveProgress', 0, 1],
  ['havePrice', 0, 1], // which signal groups the environment is exposing now
]
const slotBounds = (f) => (f === 'status' ? -1 : 0)

/** @type {{ name: string, lo: number, hi: number, group: string }[]} every input the protocol can carry, with its bounds and the group that switches it on */
export const FEATURES = [
  ...GLOBAL.map(([name, lo, hi]) => ({ name, lo, hi, group: 'global' })),
  ...['core', 'hist', 'class'].flatMap((group) =>
    Array.from({ length: SLOTS }, (_, s) =>
      SLOT_GROUPS[group].map((f) => ({ name: `${f}${s}`, lo: slotBounds(f), hi: 1, group })),
    ).flat(),
  ),
  // PRIVILEGED, for the information-value experiment only (never part of a controller that is claimed to be blind): the hidden kind of each objective, one-hot
  ...Array.from({ length: SLOTS }, (_, s) =>
    Array.from({ length: 5 }, (_, k) => ({ name: `oracle${s}_${k}`, lo: 0, hi: 1, group: 'oracle' })),
  ).flat(),
]

/** The sensory variants: which groups a controller is given. `core` is the instantaneous view; `hist` adds the controller's own per-objective history; `full` adds the
 *  per-class estimates the runtime keeps from consequences; `oracle` adds the hidden kind (privileged: used only to measure what that information is worth). */
export const SENSE = {
  core: ['global', 'core'],
  hist: ['global', 'core', 'hist'],
  full: ['global', 'core', 'hist', 'class'],
  oracle: ['global', 'core', 'hist', 'class', 'oracle'],
}
export const featuresOf = (sense) => FEATURES.filter((f) => SENSE[sense].includes(f.group))
export const inputsOf = (sense) => featuresOf(sense).length

/** Trainable weights of a network: input, recurrent (not in a stateless one), bias, output. */
export const paramCount = (inputs, hidden, stateless = false) =>
  inputs * hidden + (stateless ? 0 : hidden * hidden) + hidden + hidden * OUTPUTS + OUTPUTS
/** The widest hidden layer that keeps a network within a parameter budget (the same budget for every variant: "identical budgets"). */
export function hiddenFor(inputs, stateless, budget = 1000) {
  let h = 1
  while (paramCount(inputs, h + 1, stateless) <= budget) h++
  return h
}

/** The input vector for a named snapshot, for a sensory variant: bounded; a non-finite value is a protocol violation in the simulator and becomes 0 here. */
export function encode(snapshot, sense = 'full') {
  const fs = featuresOf(sense)
  const x = new Float64Array(fs.length)
  for (let i = 0; i < fs.length; i++) {
    const v = Number(snapshot?.[fs[i].name])
    x[i] = Number.isFinite(v) ? Math.max(fs[i].lo, Math.min(fs[i].hi, v)) : 0
  }
  return x
}

export function checkObservation(x, sense = 'full') {
  const fs = featuresOf(sense)
  if (!x || x.length !== fs.length) return [`expected ${fs.length} numbers, got ${x?.length}`]
  const bad = []
  fs.forEach((f, i) => {
    if (!Number.isFinite(x[i]) || x[i] < f.lo - 1e-9 || x[i] > f.hi + 1e-9)
      bad.push(`${f.name}=${x[i]} outside [${f.lo}, ${f.hi}]`)
  })
  return bad
}

/** An order {op, target, agent} against the schema only (the runtime checks the state). */
export function checkAction(a) {
  const o = OPS[a?.op]
  if (!o) return ['unknown operation']
  if (o.target && !(Number.isInteger(a.target) && a.target >= 0 && a.target < SLOTS)) return ['target out of range']
  if (o.agent && !(Number.isInteger(a.agent) && a.agent >= 0 && a.agent < AGENTS)) return ['agent out of range']
  return []
}

/** The reward components, each logged on its own (points). All of them are measurable outcomes of the environment: nothing is scored from a hidden field. */
export const COMPONENTS = ['completed', 'bounced', 'timeout', 'stopped', 'tokens', 'time', 'invalid']
