// The three simulator defects the contract checks found (FAILURE_CATALOG.md FC-001 to FC-003), as reproducible counterexamples: each is searched for in a frozen copy of the
// simulator as it was before the fixes (research/strategic-controller/legacy/sim-legacy.mjs), listed with the controller, level, seed and tick that show it, and then replayed
// in the current simulator under the full contract, where none of them may reproduce.
//   bun run buildScripts/strategy/counterexamples.mjs
import { join } from 'node:path'
import * as OLD from '../../research/strategic-controller/legacy/sim-legacy.mjs'
import { valueGreedy } from '../../src/client/runtime/micro/strategy/competitors.js'
import { ContractViolation, checkedStep } from '../../src/client/runtime/micro/strategy/contract.js'
import { makeHeuristic, makeRandom, rules } from '../../src/client/runtime/micro/strategy/policies.js'
import { scenario } from '../../src/client/runtime/micro/strategy/scenarios.js'
import { encode } from '../../src/client/runtime/micro/strategy/schema.js'
import * as NEW from '../../src/client/runtime/micro/strategy/sim.js'
import { args, EXPERIMENT, openLog, revision } from './lib.mjs'

const a = args()
const dir = a.dir ?? EXPERIMENT
const log = openLog(join(dir, 'logs/counterexamples/counterexamples.jsonl'), {
  type: 'run',
  what: 'simulator defects found by the contract checks, replayed in the frozen legacy simulator and in the current one',
  revision: revision(),
})
const players = {
  random: (s) => makeRandom(s),
  rules: () => rules,
  heuristic: () => makeHeuristic(),
  aggressive: () => makeHeuristic({ explore: false, jev: false, abandon: 99 }),
  delegator: () => makeHeuristic({ delegateAll: true }),
  greedy: () => valueGreedy,
}
const LEVELS = [3, 5, 6, 7, 8]
const PER = 300
const found = { 'FC-001': [], 'FC-002': [], 'FC-003': [] }
const total = {}

/** What is wrong with a legacy state, as the three defects define it (the legacy simulator has no uids: a dependency is a slot). */
function defects(st) {
  const out = []
  st.agents.forEach((ag, i) => {
    if ((ag.busy || ag.ready) && st.objs[ag.target]?.delegated !== i)
      out.push(['FC-001', `agent ${i} holds work for slot ${ag.target}, whose objective is not delegated to it`])
  })
  const g = OLD.legalActions(st)
  for (const [name, price] of [
    ['recover', 0.05],
    ['memory', 0.05],
    ['consolidate', 0.1],
  ]) {
    const i = [
      'explore',
      'execute',
      'use_llm',
      'use_jev',
      'delegate',
      'verify',
      'recover',
      'skill',
      'memory',
      'consolidate',
    ].indexOf(name)
    if (g.ops[i] && st.tokens < price - 1e-9)
      out.push(['FC-002', `${name} is legal with ${st.tokens.toFixed(4)} tokens left and costs ${price}`])
  }
  st.objs.forEach((o, s) => {
    if (o && o.dep >= 0 && st.objs[o.dep] && st.objs[o.dep] !== o && st.objs[o.dep].born > o.born)
      out.push(['FC-003', `slot ${s} waits for slot ${o.dep}, which now holds an objective that arrived later`])
  })
  return out
}

for (const [name, make] of Object.entries(players))
  for (const level of LEVELS)
    for (let i = 0; i < PER; i++) {
      const seed = (20000 + i) * 3 + 2
      const scn = scenario(level, seed, 'test')
      const st = OLD.createEpisode(scn, seed)
      const pol = make(seed)
      const hit = {}
      let first = true
      while (!st.done) {
        for (const [id, detail] of defects(st)) {
          total[id] = (total[id] ?? 0) + 1
          if (!hit[id]) hit[id] = { controller: name, level, seed, tick: st.t, detail }
        }
        OLD.step(st, pol(encode(OLD.snapshot(st)), OLD.legalActions(st), first))
        first = false
      }
      for (const [id, h] of Object.entries(hit)) {
        const episodes = found[id]
        episodes.push(h)
      }
    }

const summary = {}
for (const [id, list] of Object.entries(found)) {
  // replay each of the first examples in the current simulator, every step under the full contract
  let reproduced = 0
  for (const h of list.slice(0, 40)) {
    const seed = h.seed
    const st = NEW.createEpisode(scenario(h.level, seed, 'test'), seed)
    const pol = players[h.controller](seed)
    let first = true
    try {
      while (!st.done) {
        checkedStep(st, pol(encode(NEW.snapshot(st)), NEW.legalActions(st), first), { replay: id })
        first = false
      }
    } catch (e) {
      if (!(e instanceof ContractViolation)) throw e
      reproduced++
    }
  }
  summary[id] = {
    episodesAffected: list.length,
    ofEpisodes: Object.keys(players).length * LEVELS.length * PER,
    ticksAffected: total[id] ?? 0,
    reproducedInCurrentSimulator: reproduced,
    replayed: Math.min(40, list.length),
  }
  for (const h of list.slice(0, 20)) log.write({ type: 'counterexample', id, ...h })
}
log.write({ type: 'summary', summary })
console.log(JSON.stringify(summary, null, 1))
