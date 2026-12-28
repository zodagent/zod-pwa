// Playing episodes: one policy, one scenario, one seed. The policy is handed the OBSERVATION (the full sensory vector, names in protocol.js) and the legal list; it never sees
// the simulator. A controller that is given fewer sensory groups takes a prefix of the vector (the groups are ordered so that each variant is a prefix of the next).
import { checkAction, checkObservation, encode } from './protocol.js'
import { createEpisode, legalActions, measures, observe, step } from './world.js'

export const SENSE_ALL = 'oracle' // the vector the environment produces; the oracle group is at its end and only the information-value experiment ever reads it

/**
 * @param {any} scn
 * @param {number} seed
 * @param {(obs: Float64Array, legal: ReturnType<typeof legalActions>, first: boolean) => any} policy
 * @param {{ check?: boolean, trace?: unknown[] }} [o] `check`: assert the protocol on every observation and order; `trace`: collect every tick for replay
 */
export function playEpisode(scn, seed, policy, o = {}) {
  const st = createEpisode(scn, seed)
  let first = true
  while (!st.done) {
    const obs = encode(observe(st), SENSE_ALL)
    const legal = legalActions(st)
    const order = policy(obs, legal, first)
    first = false
    if (o.check) {
      const bad = [...checkObservation(obs, SENSE_ALL), ...(order && legal.ops[order.op] ? checkAction(order) : [])]
      if (bad.length) throw new Error(`protocol violated: ${bad.join('; ')}`)
    }
    const r = step(st, order)
    o.trace?.push({ t: st.t, order, reward: r.reward })
  }
  return { st, measures: measures(st) }
}

/** The most points an episode could hold: the completion reward of every objective. Used only to put levels of different length on one scale. */
export const potential = (scn) =>
  [...scn.initial, ...scn.arrivals].reduce((s, x) => s + 10 * ([0, 1, 1.5, 2][x.value] ?? 1), 0)
