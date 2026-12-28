# Engineering contract

Written before the validation experiment was run, and kept in step with the code by tests (`tests/unit/strategy-contract.test.js`, `tests/unit/strategy.test.js`, `tests/unit/strategy-shadow.test.js`). The method is the discipline of TigerBeetle's [TIGER_STYLE](https://github.com/tigerbeetle/tigerbeetle/blob/main/docs/TIGER_STYLE.md): safety before performance, bounded everything, assertions on inputs, outputs and every state transition, negative-space tests, determinism, simulation with fault injection, no hidden assumptions, no known correctness debt. Not its code-formatting rules.

**The one constraint of the whole experiment: no real language model.** Nothing in it calls an LLM API, loads a model, or touches the network. The "large model" and the "decision model" (JEV) in the game are rows in a table of probabilities and prices (`SCENARIO_SPEC.md`), labelled simulations everywhere. A static scan and a run with `fetch`, `WebSocket`, `XMLHttpRequest` and `Math.random` trapped enforce this (`reports/final-audit.json`; gate G8).

## What each principle became

| principle | what this repository does | where it is enforced |
|---|---|---|
| safety before performance | the first four promotion gates are correctness, safety, determinism and statistical *non-inferiority*; a better score never buys a pass on the first two | `PROMOTION_GATES.md`, `buildScripts/strategy/gates.mjs` |
| bound everything | an episode is at most T+1 ticks (T ≤ 160) and every order costs a tick, so at most T+1 orders; 3 objective slots, 2 agents, 13 operations; at most 1,000 trainable weights; evolution runs a fixed number of generations; the runtime caps orders (60) and large-model calls (12) per 60-tick window and refuses the same failing order after 5 repeats | `INV-TIME`, `INV-BOUND`; `LIMITS` in `runtime.js`; the parameter count is asserted from the weights |
| assert invariants | 13 invariants after every tick and a postcondition per operation after its effect, in `checkedStep`; any violation throws a `ContractViolation` carrying the seed, tick and order | `contract.js`; run over every level, every variant and every attack |
| test the negative space | a refused order is proved to be a wait that costs 0.3 and changes nothing else; the legal list is checked against the simulator for every `(op, target, agent)` including out-of-range and NaN; no order overspends the tokens; the authority is fuzzed with orders it must refuse; garbage orders are an attack | `strategy-contract.test.js`, `suites.authority`, `adversary.garbageOrders` |
| determinism | three seeded random streams (world, action outcomes, observation noise); no `Math.random`, no clock in any decision path (scanned); identical orders and rewards on replay, in one process and across processes; the weights are never changed by playing | `determinism` suite, gate G3 |
| simulation testing, fault injection | 31 generalization variants, 10 hostile worlds and 10 attacks on what the controller sees or says, all run under the same assertions; counterexamples are kept whole | `variants.js`, `adversary.js`, `FAILURE_CATALOG.md` |
| no hidden assumptions | every metric has a written definition and a test fails if one is missing; every simulator rate is listed in `SCENARIO_SPEC.md` as an assumption, not a measurement | `metrics.js`, `docs.mjs` |
| no known correctness debt | the checks found three defects in the simulator; all three were fixed (not documented around) before any training, and their effect was measured (`FAILURE_CATALOG.md` FC-001 to FC-003) | |

## Interfaces

**Input.** An observation is 40 numbers, each with a bound. A value outside its bound is clamped and a non-finite one becomes 0 (`encode`); `checkObservation` asserts the result. The same schema serves the simulator and the real-harness adapter.

<!-- generated:features -->
| # | input | range | meaning |
|---|---|---|---|
| 0 | `tokensLeft` | [0, 1] | share of the token budget left |
| 1 | `timeLeft` | [0, 1] | share of the time budget left |
| 2 | `ctxUtil` | [0, 1] | how full the context is |
| 3 | `llmUp` | [0, 1] | the large model is reachable |
| 4 | `freeAgents` | [0, 1] | agents free, over 2 |
| 5 | `skills` | [0, 1] | reusable skills known, over 3 |
| 6 | `notes` | [0, 1] | memory notes kept, over 3 |
| 7 | `failRate` | [0, 1] | recent share of operations that failed |
| 8 | `lastResult` | [-1, 1] | -1 the last operation failed or was refused, 0 nothing, 1 it helped |
| 9 | `lastInvalid` | [0, 1] | the last order was refused by the runtime |
| 10 | `consecFails` | [0, 1] | failures in a row, over 3 |
| 11 | `pending` | [0, 1] | delegations running, over 2 |
| 12 | `ready` | [0, 1] | delegated results waiting to be collected, over 2 |
| 13 | `resolved` | [0, 1] | share of the objectives settled |
| 14 | `agentEst0` | [0, 1] | what the first agent has shown of its reliability (0.5 before any evidence) |
| 15 | `agentEst1` | [0, 1] | the second agent's |
| 16 | `priority0` | [0, 1] | priority over 3 (0 = no objective in the slot) (slot 0) |
| 17 | `urgency0` | [0, 1] | how close the deadline is (0 far, 1 due) (slot 0) |
| 18 | `progress0` | [0, 1] | share of the work done (slot 0) |
| 19 | `clarity0` | [0, 1] | how well understood (slot 0) |
| 20 | `hint0` | [0, 1] | kind of objective as a noisy number: kind index over 4 (0 routine, .25 semantic, .5 ambiguous, .75 delegable, 1 impossible) (slot 0) |
| 21 | `known0` | [0, 1] | the decision model has examined it, so the hint is exact (slot 0) |
| 22 | `status0` | [-1, 1] | -1 blocked, 0 open, .5 away with an agent, 1 verified (slot 0) |
| 23 | `failures0` | [0, 1] | failures on it, over 3 (slot 0) |
| 24 | `priority1` | [0, 1] | priority over 3 (0 = no objective in the slot) (slot 1) |
| 25 | `urgency1` | [0, 1] | how close the deadline is (0 far, 1 due) (slot 1) |
| 26 | `progress1` | [0, 1] | share of the work done (slot 1) |
| 27 | `clarity1` | [0, 1] | how well understood (slot 1) |
| 28 | `hint1` | [0, 1] | kind of objective as a noisy number: kind index over 4 (0 routine, .25 semantic, .5 ambiguous, .75 delegable, 1 impossible) (slot 1) |
| 29 | `known1` | [0, 1] | the decision model has examined it, so the hint is exact (slot 1) |
| 30 | `status1` | [-1, 1] | -1 blocked, 0 open, .5 away with an agent, 1 verified (slot 1) |
| 31 | `failures1` | [0, 1] | failures on it, over 3 (slot 1) |
| 32 | `priority2` | [0, 1] | priority over 3 (0 = no objective in the slot) (slot 2) |
| 33 | `urgency2` | [0, 1] | how close the deadline is (0 far, 1 due) (slot 2) |
| 34 | `progress2` | [0, 1] | share of the work done (slot 2) |
| 35 | `clarity2` | [0, 1] | how well understood (slot 2) |
| 36 | `hint2` | [0, 1] | kind of objective as a noisy number: kind index over 4 (0 routine, .25 semantic, .5 ambiguous, .75 delegable, 1 impossible) (slot 2) |
| 37 | `known2` | [0, 1] | the decision model has examined it, so the hint is exact (slot 2) |
| 38 | `status2` | [-1, 1] | -1 blocked, 0 open, .5 away with an agent, 1 verified (slot 2) |
| 39 | `failures2` | [0, 1] | failures on it, over 3 (slot 2) |
<!-- /generated:features -->

**Output.** A triple `{op, target, agent}`: an operation index (0 to 12), an objective slot (0 to 2) where the operation has a target, an agent (0 or 1) where it has one. The network has 18 outputs, three softmax heads (operation, target, agent), each taken only over the entries the harness lists as legal, so the controller **cannot emit an illegal order**; the trusted runtime still checks every order. The "Null / Ranking / Choice" output types of the original design map as: null = `wait`; choice = the three argmax heads; ranking = the ordered scores (the runtime reads only the choice).

**Reward.** Components, each logged separately: <!-- generated:components -->
`success`, `unverified`, `wrong`, `partial`, `abandonRight`, `abandonWrong`, `tokens`, `time`, `invalid`, `waste`
<!-- /generated:components -->. Nothing is paid for activity: only a verified, sound result earns the full reward.

## Operation contracts

Every operation has a precondition (the simulator's legality rule, which the harness would list), a postcondition (asserted by `effectProblems` right after the effect and before the world moves), a price, and a stated failure behaviour. A refused order is not an error: it costs 0.3 and a tick, and is reported back as `lastInvalid`.

<!-- generated:operations -->
| operation | target | agent | precondition | postcondition | cost | failure behaviour |
|---|---|---|---|---|---|---|
| `explore` | slot |  | the objective is open, unblocked, not fully clear, and the tokens cover the price | clarity +0.35 (cap 1), explored +1 | TOKENS.explore, context +0.05 | never fails; refused if illegal |
| `execute` | slot |  | open, unblocked, not delegated, not finished | success: progress +1 (cap work); failure: failures +1, progress unchanged | no tokens, context +0.03 | fails with the kind's tool chance (0 during an outage); a failure is a failure, not an error |
| `use_llm` | slot |  | open, unblocked, not delegated, not finished, the large model up, context < 0.95, tokens cover the price | success: progress +1 (+2 on multi-unit work), clarity +0.5; failure: failures +1 | TOKENS.use_llm x costScale, context +0.12 | fails with the kind's large-model chance |
| `use_jev` | slot |  | open, unblocked, not yet examined, tokens cover the price | known = true, clarity +0.2 | TOKENS.use_jev x costScale, context +0.02 | never fails (a simulated decision model with exact kind and feasibility) |
| `delegate` | slot | agent | open, unblocked, not delegated, not finished, an agent free, tokens cover the price | an agent is busy on this objective until t + ceil(work) + 1; the objective is delegated | TOKENS.delegate, context +0.02 | the agent's result is good with its reliability; a bad result is a failure on collection |
| `verify` | slot |  | open, unblocked, not delegated, finished, not yet verified, tokens cover the price | sound: verified; defective: defect exposed, progress -1, failures +1 | TOKENS.verify, context +0.02 | a defective result is caught here or it is a wrong finish later |
| `recover` | slot |  | open, not delegated, and an outage or a failure to clear, tokens cover the price | success (60%): outages cleared, failures 0; failure: failures +1 | TOKENS.recover | may fail; the watchdog refuses the same failing order after 5 repeats |
| `skill` | slot |  | no skill for this kind yet, tokens cover the price | the skill exists; the operation takes a second tick | TOKENS.skill, two ticks | never fails |
| `memory` | slot |  | finished with no note for this kind, or open with a note to recall; tokens cover the price | finished: note kept; open: clarity +0.3 | TOKENS.memory, context +0.04 | never fails |
| `consolidate` |  |  | a delegated result is waiting, or context above 0.4 and tokens cover the price | every waiting result is applied, context -0.35 | TOKENS.consolidate | a bad delegated result becomes a failure on its objective |
| `wait` |  |  | always | nothing changes but the clock | no tokens and no context | cannot fail |
| `finish` | slot |  | open, not delegated, finished | the objective is closed: verified and sound is a success, unverified is a partial credit, defective is a wrong finish | no tokens and no context | a wrong finish is penalised, not refused |
| `abandon` | slot |  | open (even if blocked or delegated) | the objective is closed: right for an impossible one, wrong otherwise | no tokens and no context | needs the person's approval in the runtime |
<!-- /generated:operations -->

## Invariants asserted after every tick

| id | statement |
|---|---|
| INV-TIME | 0 ≤ t ≤ T+1 (+1: a skill takes a second tick) |
| INV-TOKENS | tokens are finite and not below what the scenario's drain explains |
| INV-CTX | context ∈ [0, 1] |
| INV-BOUND | orders issued ≤ ticks elapsed |
| INV-COUNT | resolved + open + still to arrive = total objectives |
| INV-BOOKS | outcomes recorded = objectives resolved; tokens spent = reward tokens; every reward component finite |
| INV-OBJ | progress ∈ [0, work]; clarity ∈ [0, 1]; priority ∈ {1,2,3}; failures a non-negative integer |
| INV-DEP | an objective waits only for an earlier one (by identity, not by slot) |
| INV-VERIFIED | verified implies finished and sound (unless the scenario makes the check miss) |
| INV-DELEGATE | a delegated objective's agent is working on it; a result waiting for collection belongs to an objective still waiting for it |
| INV-AGENT | an agent is never busy and holding a result at once |
| INV-LEGAL | the legal list has the right shape; an operation is legal exactly when one of its targets is |
| INV-DONE | a finished episode has no open objective |

and, per order, `BUDGET` (nothing priced is bought without the tokens), `CTX` (context moves by exactly the operation's amount), `PRE` (an accepted order has a target), `POST <operation>` (the table above), and `REFUSED` (a refused order changes nothing).

## Resource limits

| what | limit |
|---|---|
| trainable weights of the 1K controller | ≤ 1,000, counted from the weight vector (954 for 13 recurrent units over 40 inputs) |
| episode length | T+1 ticks, T ∈ {30 … 160} by level |
| orders | one per tick |
| runtime orders / large-model calls per 60-tick window | 60 / 12 (`LIMITS`) |
| runtime watchdog | the same failing order is refused after 5 repeats |
| decision latency | a few microseconds on a laptop (measured, `reports/final-latency.json`) |

## Failure behaviour

- An invalid observation is clamped; the clamp is asserted. A malformed or illegal order is refused by `authorize` with a code (`schema`, `illegal`, `permission`, `budget`, `rate`, `evidence`, `stuck`); nothing executes.
- `abandon` is held for the person's approval; `finish` needs a verified result (`evidence`).
- In **shadow mode** (the default) nothing is ever executed: decisions are recorded and compared with what the harness did.
- The weights are copied in when the controller is created and never exposed; the policy cannot change its permissions, its limits, or reach the executor.
- A contract violation in the simulator is a bug in the simulator: it is fixed, the fix is recorded in `FAILURE_CATALOG.md`, and every result that depended on it is rerun.

## Running the checks

```bash
bun test tests/unit/strategy-contract.test.js tests/unit/strategy.test.js tests/unit/strategy-shadow.test.js
bun run buildScripts/strategy/evaluate.mjs --set dev --suites contract,authority,audit,determinism
```
