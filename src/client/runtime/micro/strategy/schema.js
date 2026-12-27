// The contract between the strategic controller and the harness, simulated or real: what it sees (the observation), what it may ask for (the action) and what it
// is scored on (the reward components). Everything here is versioned and bounded; the simulator and the production adapter both build observations through the
// same schema, so the simulator cannot teach behaviour the production interface cannot express.
//
// The policy is a player, not a language model: it never reads text. The harness turns its state into a fixed vector of numbers, and the policy answers with a
// triple (operation, target objective, agent) that the runtime validates before anything runs.

export const OBS_VERSION = 1
export const ACT_VERSION = 1
export const REWARD_VERSION = 1

export const SLOTS = 3 // objectives the controller can attend to at once
export const AGENTS = 2 // helpers it can delegate to

/** The operations. Ids are stable; new ones are appended and bump ACT_VERSION. `target` says whether the operation is aimed at one objective slot. */
export const OPS = [
  { name: 'explore', target: true }, // look into an objective: clarity up, its kind a little clearer
  { name: 'execute', target: true }, // do work with the cheap local tool
  { name: 'use_llm', target: true }, // ask the large model: strong, costly
  { name: 'use_jev', target: true }, // ask the decision model: cheap, reveals what kind of objective it is and whether it can be done
  { name: 'delegate', target: true, agent: true }, // hand the objective to an agent (it works in parallel)
  { name: 'verify', target: true }, // independent check of the result
  { name: 'recover', target: true }, // clear a failure (an outage, a stuck state)
  { name: 'skill', target: true }, // invest: make a reusable skill for this kind of objective
  { name: 'memory', target: true }, // invest or recall: store a note on a finished objective, or recall one for an open objective
  { name: 'consolidate', target: false }, // collect delegated results and compact the context
  { name: 'wait', target: false }, // let time pass (the NULL answer)
  { name: 'finish', target: true }, // declare an objective done
  { name: 'abandon', target: true }, // give an objective up
]
export const OP = Object.fromEntries(OPS.map((o, i) => [o.name, i]))

/** The policy's output vector: one score per operation, then one per slot, then one per agent. Each part is its own softmax over the legal entries. */
/** @type {Record<string, [number, number]>} */
export const OUT = {
  ops: [0, OPS.length],
  target: [OPS.length, OPS.length + SLOTS],
  agent: [OPS.length + SLOTS, OPS.length + SLOTS + AGENTS],
}
export const OUTPUTS = OUT.agent[1]
/** @type {[number, number][]} */
export const GROUPS = [OUT.ops, OUT.target, OUT.agent]

const SLOT_FEATURES = ['priority', 'urgency', 'progress', 'clarity', 'hint', 'known', 'status', 'failures']
/** Every input: [name, low, high]. A snapshot value outside its bounds is clamped; a non-finite one becomes 0. */
/** @type {[string, number, number][]} */
export const FEATURES = [
  ['tokensLeft', 0, 1], // share of the token budget left
  ['timeLeft', 0, 1], // share of the time budget left
  ['ctxUtil', 0, 1], // how full the context is
  ['llmUp', 0, 1], // the large model is reachable
  ['freeAgents', 0, 1], // agents free, over AGENTS
  ['skills', 0, 1], // reusable skills known, over 3
  ['notes', 0, 1], // memory notes kept, over 3
  ['failRate', 0, 1], // recent share of operations that failed
  ['lastResult', -1, 1], // -1 the last operation failed or was refused, 0 nothing, 1 it helped
  ['lastInvalid', 0, 1], // the last order was refused by the runtime
  ['consecFails', 0, 1], // failures in a row, over 3
  ['pending', 0, 1], // delegations running, over AGENTS
  ['ready', 0, 1], // delegated results waiting to be collected, over AGENTS
  ['resolved', 0, 1], // share of the objectives settled
  ['agentEst0', 0, 1], // what the first agent has shown of its reliability (0.5 before any evidence)
  ['agentEst1', 0, 1],
  ...Array.from({ length: SLOTS }, (_, s) =>
    SLOT_FEATURES.map((f) => /** @type {[string, number, number]} */ ([`${f}${s}`, f === 'status' ? -1 : 0, 1])),
  ).flat(),
]
export const FEATURE_NAMES = FEATURES.map((f) => f[0])
export const INPUTS = FEATURES.length

/** Weights in a network of `hidden` units: input, recurrent, bias, output (the count the budget is checked against). */
export const paramCount = (hidden, stateless = false) =>
  INPUTS * hidden + (stateless ? 0 : hidden * hidden) + hidden + hidden * OUTPUTS + OUTPUTS

/** The input vector for a snapshot of named numbers: bounded, with anything unusable replaced by 0. */
export function encode(snapshot) {
  const x = new Float64Array(INPUTS)
  for (let i = 0; i < INPUTS; i++) {
    const [name, lo, hi] = FEATURES[i]
    const v = Number(snapshot?.[name])
    x[i] = Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0
  }
  return x
}

/** Check an observation vector against the schema. Returns the problems found (an empty list means it is valid). */
export function checkObservation(x) {
  const problems = []
  if (!x || x.length !== INPUTS) return [`expected ${INPUTS} numbers, got ${x?.length}`]
  for (let i = 0; i < INPUTS; i++) {
    const [name, lo, hi] = FEATURES[i]
    if (!Number.isFinite(x[i]) || x[i] < lo - 1e-9 || x[i] > hi + 1e-9)
      problems.push(`${name}=${x[i]} outside [${lo}, ${hi}]`)
  }
  return problems
}

/** Check an order {op, target, agent} against the schema (not against the state: the runtime does that). */
export function checkAction(a) {
  const o = OPS[a?.op]
  if (!o) return ['unknown operation']
  if (o.target && !(Number.isInteger(a.target) && a.target >= 0 && a.target < SLOTS)) return ['target out of range']
  if (o.agent && !(Number.isInteger(a.agent) && a.agent >= 0 && a.agent < AGENTS)) return ['agent out of range']
  return []
}

/** The reward components, each logged on its own. Cost components are negative. */
export const COMPONENTS = [
  'success',
  'unverified',
  'wrong',
  'partial',
  'abandonRight',
  'abandonWrong',
  'tokens',
  'time',
  'invalid',
  'waste',
]
