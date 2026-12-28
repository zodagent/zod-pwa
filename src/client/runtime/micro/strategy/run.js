// Playing episodes: one policy, one scenario, one seed. The same loop serves training, benchmarks, tests and the shadow-mode comparison.

import { measures } from './measures.js'
import { checkAction, checkObservation, encode } from './schema.js'
import { createEpisode, legalActions, snapshot, step } from './sim.js'

/**
 * @param {import('./scenarios.js').Scenario} scn
 * @param {number} seed
 * @param {import('./policies.js').Policy} policy
 * @param {{ check?: boolean, trace?: unknown[] }} [o] `check`: assert the schema on every observation and order (slower; for tests); `trace`: collect every tick for replay
 */
export function playEpisode(scn, seed, policy, o = {}) {
  const st = createEpisode(scn, seed)
  let first = true
  while (!st.done) {
    const obs = encode(snapshot(st))
    const legal = legalActions(st)
    const order = policy(obs, legal, first)
    first = false
    if (o.check) {
      const bad = [...checkObservation(obs), ...(legal.ops[order.op] ? checkAction(order) : [])]
      if (bad.length) throw new Error(`schema violated: ${bad.join('; ')}`)
    }
    const r = step(st, order)
    o.trace?.push({ t: st.t, obs, order, reward: r.reward, comps: r.comps })
  }
  return { st, measures: measures(st), acc: { ...st.acc } }
}

/** Mean of every number over a list of results. */
export function meanOf(list, pick = (x) => x) {
  const out = {}
  for (const r of list) for (const [k, v] of Object.entries(pick(r))) if (Number.isFinite(v)) out[k] = (out[k] ?? 0) + v
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v / list.length]))
}
