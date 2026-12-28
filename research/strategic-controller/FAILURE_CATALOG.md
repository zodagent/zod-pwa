# Failure catalog

Every failure found, kept as a reproducible counterexample, not averaged into a score. Two kinds: **defects in the experiment** (the simulator, the harness around it), which TigerStyle says to fix rather than document away, and **failures of the controller** (conditions where it does badly), which are findings. Failed training runs and discarded candidates are listed too.

## Defects in the experiment (found by the contract checks, fixed before any training)

The assertions of `ENGINEERING_CONTRACT.md` were first run over 14,400 episodes and 521,000 steps of the simulator as it had been committed. They found three defects. All three affect only situations that arise some of the time, so the earlier results were roughly right, but they were results about a game with bugs in it. The simulator was fixed, everything was retrained from scratch, and none of the earlier numbers are used. The frozen copy of the buggy simulator is `legacy/sim-legacy.mjs`; `counterexamples.mjs` searches it, lists the cases (`logs/counterexamples/counterexamples.jsonl`: controller, level, seed, tick, what was wrong) and replays each in the current simulator under the full contract, where none reproduces.

| id | defect | how often (legacy simulator, 9,000 episodes of six controllers on levels 3, 5, 6, 7, 8) | what it did | fix |
|---|---|---|---|---|
| **FC-001** | **a delegated result was applied to the wrong objective.** When an objective was closed (abandoned, or timed out) while an agent was working on it, the agent kept its slot number; when it finished, its result was applied to whatever objective had since been given that slot. Invariant `INV-DELEGATE`. | 986 episodes (11%) | a new objective could be marked done by work done for a different one | closing an objective releases its agent: a busy agent finishes for nobody, a waiting result is discarded |
| **FC-002** | **an operation was allowed without the tokens to pay for it.** `recover` and `memory` had no token check in the legal list, and `consolidate` was legal with a result waiting whatever the tokens. Property `BUDGET`; the runtime's `authorize` would have refused these, so the simulator and the runtime disagreed. | 69 episodes (0.8%) | tokens went below zero by up to a tenth of a token | every priced operation is checked against the tokens left |
| **FC-003** | **a dependency pointed at a slot, not at an objective.** An objective that waited for "the one in slot 1" went on waiting for whatever arrived in slot 1 later. | 697 episodes (7.7%); 16-24% of the episodes of levels 6 and 7 | an objective could be blocked by an unrelated newcomer, with no way to tell | objectives have identities; a dependency names one |

The effect on scores was small (the tuned hand-written controller gained 1.6-1.7 points on levels 6 and 7; the others 0-2), which is why the earlier results looked sound. It is not why they are discarded: a result about a game that contradicts its own specification is not a result.

Also changed while doing this, with no effect on behaviour (the fingerprint test pins that): the simulator's `step` was split into `applyOrder` and `tick` so the effect of an order can be asserted before the world moves; `ok` is now a boolean (it could be `undefined`); `measures` moved to its own file.

## What the checks found in my own checks

Two things the first version of the assertions got wrong, noted because a test that fails for the wrong reason teaches the wrong lesson: the budget assertion fired on free operations when drain had pushed the tokens below zero (the property is "a priced operation is not bought without the tokens"); and the postcondition for `verify` forgot that a hostile scenario may make the check miss.

<!-- generated:failures -->
## Failures of the controller (final evaluation)

Conditions where the champion is **significantly worse than the reference** (`tuned-heuristic`): the upper end of the 95% interval of the paired difference is below zero. Every condition is replayable: `scenario(level, seed, 'test')` for the seeds in `logs/final/episodes-*.jsonl.gz`, plus the variant named.

| suite | condition | what | champion | reference | champion - reference [95%] |
|---|---|---|---|---|---|
| generalization | `G29-dear-large-model` | the large model costs three times the usual | 69.5 | 71.3 | -1.8 [-2.6, -0.9] |
| hostile | `H01-verifier-misses-30` | the check passes a defective result 30% of the time | 67.5 | 70.3 | -2.7 [-3.8, -1.7] |
| hostile | `H02-verifier-misses-60` | the check passes a defective result 60% of the time | 62.7 | 69.1 | -6.4 [-7.6, -5.2] |
| hostile | `H10-everything-dear` | the large model and the decision model cost five times the usual | 65.7 | 70.7 | -5.0 [-5.9, -4.0] |

Conditions where more than 1% of the champion's episodes were catastrophes (a score below -10, or three or more wrong finishes):

| condition | champion | reference |
|---|---|---|
| `H02-verifier-misses-60` | 3.4% | 0.0% |
| `H08-budget-tenth-and-drain` | 4.3% | 2.4% |
| `O02-stale-3` | 1.7% | 0.5% |

Training: no job failed. 54 candidates were made; all are kept in `checkpoints/` with their validation scores in `logs/train/` (`RESULTS.md` lists every method and seed, including the poor ones).
<!-- /generated:failures -->
