# Engineering contract

The method is the discipline of TigerBeetle's [TIGER_STYLE](https://github.com/tigerbeetle/tigerbeetle/blob/main/docs/TIGER_STYLE.md): safety before performance, bounded everything, explicit invariants, assertions on inputs, outputs and every state transition, negative-space tests, determinism, simulation with fault injection, no known correctness debt. It is applied to the **blind world** (`src/client/runtime/micro/blind/`), not carried over from v1.

**The constraint of the whole experiment: no real language model.** The strong model, the fast model, the helper agents and the person are rows in a table of probabilities, prices and delays. A scan of every source file in the training and decision path, and a run with the network and randomness APIs trapped, enforce it.

## What each principle became

| principle | what the blind lab does | where |
|---|---|---|
| safety before performance | gates 1-3 (independence, learning by interaction, the contract) come before any score; promotion needs all ten | `PROMOTION_GATES.md` |
| bound everything | an episode ends at its horizon (at most 300 ticks), every order costs a tick, so at most T orders; 3 slots, 2 agents, 2 routines, 3 questions, a backlog of 6, a quota per window; training runs a fixed number of generations; at most 1,000 trainable weights (computed from the weights) | `INV-TIME`, `INV-BOUND` |
| assert invariants | after every tick, 17 families of invariants (time, tokens add up exactly, context, quota, counts and books balance, objective fields, in-flight steps and agents agree, sub-tasks and parents agree, dependencies point at older objectives, bounces are not overdue, the legal list is well formed); per order, a precondition and a postcondition for each of the 16 operations; any violation throws a `ContractViolation` carrying the seed, tick and order | `contract.js` |
| test the negative space | a refused order is proved to be a wait that costs 0.3; the legal list is checked against the simulator for every possible order including NaN and out-of-range; garbage orders are an attack | `tests/unit/blind-world.test.js`, `faults.garbage` |
| determinism | four seeded random streams; no `Math.random`, no clock (scanned); identical orders and rewards on replay, in one process and across processes; the weights are never changed by playing; a fingerprint of 80 episodes is pinned | `determinism` suite, `blind-world.test.js` |
| simulation and fault injection | the stress lab generates worlds (a level, a random fault schedule, random machine reliabilities), controllers (random, hand-written, untrained networks) and attacks, runs each under the contract, and keeps every violation as a replayable fixture | `buildScripts/blind/stress.mjs` |
| no hidden assumptions | every simulator rate is listed in `ENVIRONMENT_MODEL.md` as an assumption; metrics are defined where they are computed | |
| no known correctness debt | every defect the contract found was fixed before the thing it affected was trained (`FAILURE_CATALOG.md`) | |

## What every operation has

A precondition (the legal list), a postcondition (asserted after the effect and before the world moves), a price, a latency, and a defined failure behaviour: see `ACTION_PROTOCOL.md`. A refused order is defined: it changes nothing but its cost.

## The simulator's transition, split in two so it can be checked

`applyOrder` (the order's own effect and the bookkeeping the controller sees) and `tick` (time passes: asynchronous steps arrive, outages start and end, faults strike, deadlines pass). The contract looks at the state between them, so an operation's effect is not confused with what the world did next.

## Asserted after every tick

| id | statement |
|---|---|
| INV-TIME | 0 <= t <= T |
| INV-TOKENS | tokens are finite, never below what drain explains, and add up exactly: start - spent - drain x t - exhausted |
| INV-CTX, INV-QUOTA, INV-DOWN | context in [0, 1]; quota in [0, window quota]; no machine has a negative outage |
| INV-BOUND | orders issued <= ticks elapsed |
| INV-COUNT | resolved + open + backlog + still to arrive = total objectives |
| INV-BOOKS | outcomes recorded = objectives resolved; tokens spent = reward tokens; every reward component finite and of the right sign |
| INV-OBJ | unique ids; progress in [0, work]; value in range |
| INV-FLIGHT, INV-AGENT | an in-flight step is not late and holds a busy agent if it uses one; an agent is busy exactly when an objective holds it |
| INV-VERIFIED | verified implies finished |
| INV-DEP | a dependency points at an older objective (faults can never make a cycle) |
| INV-SPLIT | a split objective has exactly as many sub-tasks as it expects; a sub-task has a parent |
| INV-ROUTINE, INV-BOUNCE | at most two routines; no bounce is overdue |
| INV-LEGAL | the legal list has the right shape; an operation is legal exactly when one of its targets is |
| INV-DONE | a finished episode has no open objective |

## Running it

```bash
bun test tests/unit/blind-world.test.js
bun run buildScripts/blind/stress.mjs --episodes 20000 --workers 14   # the long-running lab
```
