// A worker of the real-game trainer: plays batches of games with given weights and reports the mean score. One worker, one process-like world: the game's seams are per worker.
import { playGame } from '../src/client/runtime/micro/real/harness-game.js'
import { policyOf } from '../src/client/runtime/micro/real/policy.js'

self.onmessage = async (e) => {
  const { id, weights, seeds } = e.data
  const controller = weights ? policyOf(Float64Array.from(weights)) : null
  const sums = { score: 0, done: 0, honest: 0, wrong: 0, none: 0, chat: 0, dec: 0 }
  for (const seed of seeds) {
    const r = await playGame(seed, controller)
    sums.score += r.score
    sums[r.outcome]++
    sums.chat += r.world.sys2
    sums.dec += r.world.sys1
  }
  postMessage({
    id,
    n: seeds.length,
    ...Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, v / seeds.length])),
  })
}
