// A worker of the session trainer: plays batches of sessions with given weights (or with System 3 left out) and reports the means.
import { playSession } from '../src/client/runtime/micro/real/harness-session.js'
import { sessionPolicyOf } from '../src/client/runtime/micro/real/session-policy.js'

self.onmessage = async (e) => {
  const { id, weights, seeds } = e.data
  const controller = weights ? sessionPolicyOf(Float64Array.from(weights)) : null
  const sum = { outcome: 0, cost: 0, correct: 0, tasks: 0, s1: 0, s2: 0, replays: 0, renders: 0, wrong: 0 }
  for (const seed of seeds) {
    const r = await playSession(seed, controller)
    sum.outcome += r.outcome
    sum.cost += r.cost
    sum.correct += r.correct
    sum.tasks += r.tasks.length
    sum.s1 += r.requests.s1
    sum.s2 += r.requests.s2
    sum.replays += r.replays
    sum.renders += r.renders
    sum.wrong += r.tasks.filter((t) => t.outcome === 'wrong').length
  }
  postMessage({ id, n: seeds.length, ...sum })
}
