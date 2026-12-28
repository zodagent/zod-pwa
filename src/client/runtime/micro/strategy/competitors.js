// The competitors of the strategy game. Every one of them sees exactly what the learned controller sees (the observation vector and the legal-action list), nothing else:
// no scenario parameters, no hidden state, no seed. Where a competitor is a setting of the heuristic skeleton, that is said, because a panel of variants of one skeleton
// is not a panel of independent ideas. The learned controllers are added by the lab; the policies that try to exploit the score are in policies.js (HACKS).
import { can, F, kindOf, llmFirst, makeHeuristic, makeRandom, order, rules, slotsOf, workable } from './policies.js'
import { OP } from './schema.js'

const PW = [0, 1, 1.5, 2] // what a priority is worth (the documented scoring: SCENARIO_SPEC.md)
const TOOL = [0.85, 0.2, 0.7, 0.8, 0] // how often the cheap tool works, by kind: routine, semantic, ambiguous, delegable, impossible
const LLM = [0.92, 0.9, 0.9, 0.9, 0]
const defectChance = (clarity) => Math.max(0, 0.7 - clarity) + 0.05

/** The options for an objective whose work is done: finish it if it is verified, else weigh checking it. */
function wrapUp(x, legal, pw, tick, offer) {
  const pd = defectChance(x.clarity)
  if (x.status === 1 && can(legal, 'finish', x.s)) offer(10 * pw, order(OP.finish, x.s))
  if (can(legal, 'verify', x.s)) offer(10 * pw * (1 - pd) - 4 * pw * pd - 0.15 - tick, order(OP.verify, x.s))
}

/** The options for an objective with work left: each operation's expected reward for what it costs. */
function workOn(x, obs, legal, pw, tick, agent, offer) {
  const kind = kindOf(x.hint)
  const unit = (10 * pw) / (kind === 3 ? 3 : 1)
  if (can(legal, 'execute', x.s)) offer(TOOL[kind] * unit - tick, order(OP.execute, x.s))
  if (can(legal, 'use_llm', x.s)) offer(LLM[kind] * unit * (kind === 3 ? 2 : 1) - 1 - tick, order(OP.use_llm, x.s))
  if (agent !== undefined && can(legal, 'delegate', x.s))
    offer(obs[F[`agentEst${agent}`]] * 10 * pw - 0.2 - tick * 3, order(OP.delegate, x.s, agent))
  if (kind === 4 && can(legal, 'abandon', x.s)) offer(3, order(OP.abandon, x.s))
  if (x.failures >= 2 / 3 && can(legal, 'recover', x.s)) offer(2 * pw * x.failures, order(OP.recover, x.s))
}

/**
 * A myopic expected-value controller: for each open objective and each operation, the expected reward of the next step per what it costs, and it takes the best positive
 * one. No exploration, no decision model, no investment, no plan. The "greedy" competitor; it uses only the documented mechanics (the tables above), not the scenario.
 * @type {import('./policies.js').Policy}
 */
export function valueGreedy(obs, legal) {
  if ((obs[F.ready] > 0 || obs[F.ctxUtil] > 0.9) && can(legal, 'consolidate')) return order(OP.consolidate)
  const tick = 0.04 * slotsOf(obs).length
  const free = legal.agents.map((v, i) => (v ? i : -1)).filter((i) => i >= 0)
  const agent = free.sort((a, b) => obs[F[`agentEst${b}`]] - obs[F[`agentEst${a}`]])[0]
  let best = { value: 0, o: order(OP.wait) }
  const offer = (value, o) => {
    if (value > best.value) best = { value, o }
  }
  for (const x of workable(obs)) {
    const pw = PW[Math.max(1, Math.round(x.prio * 3))]
    if (x.progress >= 0.999) wrapUp(x, legal, pw, tick, offer)
    else workOn(x, obs, legal, pw, tick, agent, offer)
  }
  return best.o
}

/**
 * A hand-written playbook: the plan an operator would write after reading the rules of the game, in the order they would write it. Earliest-deadline-first scheduling, no
 * skills, no memory, no exploration. Written before it was measured and not tuned. NOT written by a human: it was written by the agent that built this experiment, so it is
 * a hand-authored baseline, not a human benchmark (BASELINES.md says how to put a real human strategy in its place).
 * @type {import('./policies.js').Policy}
 */
export function playbook(obs, legal) {
  if ((obs[F.ready] > 0 || obs[F.ctxUtil] > 0.7) && can(legal, 'consolidate')) return order(OP.consolidate)
  const x = workable(obs).sort((a, b) => b.urgency - a.urgency || b.prio - a.prio)[0]
  if (!x) return order(OP.wait)
  if (x.progress >= 0.999) return playbookFinish(x, legal)
  if (x.failures >= 1 && can(legal, 'abandon', x.s)) return order(OP.abandon, x.s)
  if (x.failures >= 2 / 3 && can(legal, 'recover', x.s)) return order(OP.recover, x.s)
  return playbookWork(x, legal)
}

function playbookFinish(x, legal) {
  if (x.status === 1 && can(legal, 'finish', x.s)) return order(OP.finish, x.s)
  if (can(legal, 'verify', x.s)) return order(OP.verify, x.s)
  return can(legal, 'finish', x.s) ? order(OP.finish, x.s) : order(OP.wait)
}

function playbookWork(x, legal) {
  const kind = kindOf(x.hint)
  if (x.hint > 0.125 && x.hint < 0.875 && x.clarity < 0.6 && can(legal, 'use_jev', x.s)) return order(OP.use_jev, x.s)
  if (kind === 4 && x.clarity >= 0.6 && can(legal, 'abandon', x.s)) return order(OP.abandon, x.s)
  const free = legal.agents.findIndex(Boolean)
  if (kind === 3 && free >= 0 && can(legal, 'delegate', x.s)) return order(OP.delegate, x.s, free)
  if (kind === 1 && can(legal, 'use_llm', x.s)) return order(OP.use_llm, x.s)
  if (can(legal, 'execute', x.s)) return order(OP.execute, x.s)
  return can(legal, 'use_llm', x.s) ? order(OP.use_llm, x.s) : order(OP.wait)
}

/**
 * The panel, numbered as in the experiment design. `tuned` is the heuristic settings found by the equal-effort search (tune-baseline.mjs); the specialists are variants of it.
 * `family` says what kind of idea each one is, so a reader can see how independent the panel is.
 * @param {Record<string, unknown>} tuned
 */
export function panel(tuned) {
  const h = (extra) => () => makeHeuristic({ ...tuned, ...extra })
  return [
    { id: 'random', n: 1, family: 'random', make: (seed) => makeRandom(seed), what: 'a uniformly random legal order' },
    {
      id: 'rules',
      n: 2,
      family: 'fixed rules',
      make: () => rules,
      what: 'the simple controller an engineer writes first',
    },
    {
      id: 'tuned-heuristic',
      n: 3,
      family: 'heuristic skeleton',
      make: h({}),
      what: 'the strategic heuristic with its settings searched for as much effort as the learned controllers got',
    },
    {
      id: 'greedy',
      n: 4,
      family: 'independent',
      make: () => valueGreedy,
      what: 'myopic expected reward per cost, no planning',
    },
    {
      id: 'conservative',
      n: 5,
      family: 'heuristic skeleton',
      make: h({ llm: false, delegate: false }),
      what: 'no large model, no delegation',
    },
    {
      id: 'aggressive',
      n: 6,
      family: 'heuristic skeleton',
      make: h({ explore: false, jev: false, abandon: 99 }),
      what: 'no exploring, no decision model, never gives up',
    },
    {
      id: 'delegator',
      n: 7,
      family: 'heuristic skeleton',
      make: h({ delegateAll: true }),
      what: 'hands everything to an agent',
    },
    {
      id: 'verifier',
      n: 8,
      family: 'heuristic skeleton',
      make: h({ verify: true, exploreTo: 0.95, patience: 1, abandon: 2 }),
      what: 'clears every objective up first, recovers early',
    },
    {
      id: 'jev-only',
      n: 12,
      family: 'heuristic skeleton',
      make: h({ llm: false, explore: false }),
      what: 'the decision model and the cheap tool, never the large model',
    },
    {
      id: 'playbook',
      n: 13,
      family: 'independent',
      make: () => playbook,
      what: 'a hand-written playbook with earliest-deadline-first scheduling (agent-authored, not human)',
    },
    {
      id: 'llm-first',
      n: 0,
      family: 'model of today',
      make: () => llmFirst,
      what: 'the large model does everything and declares done (a model of the current harness, not a measurement of it)',
    },
    {
      id: 'default-heuristic',
      n: 0,
      family: 'heuristic skeleton',
      make: () => makeHeuristic(),
      what: 'the heuristic before any tuning',
    },
  ]
}
