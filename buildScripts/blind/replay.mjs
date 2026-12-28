// Deterministic replay of a recorded failure: the fixture holds the scenario, the seed and the orders the controller gave up to the failure; replaying them under the contract
// must give the same violation (while the bug exists) and none (once it is fixed). Every fixture in research/blind-controller/fixtures/regressions is a permanent regression test.
import { ContractViolation, checkedStep } from '../../src/client/runtime/micro/blind/contract.js'
import { createEpisode } from '../../src/client/runtime/micro/blind/world.js'

/** @returns {string[] | null} the problems found by the replay, or null if the whole recorded sequence now passes */
export function replayFixture(fx) {
  const st = createEpisode(fx.scenario, fx.seed)
  try {
    for (const order of fx.orders) {
      if (st.done) break
      checkedStep(st, order, { replay: true, seed: fx.seed })
    }
    return null
  } catch (e) {
    if (!(e instanceof ContractViolation)) throw e
    return e.problems
  }
}
