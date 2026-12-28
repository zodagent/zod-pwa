# Sensory protocol (version 1)

One versioned schema, `src/client/runtime/micro/blind/protocol.js`, used by the simulator and (through `adapter.js`) by the real-harness adapter. An observation is a vector of bounded numbers; each variant of a controller is given a **prefix** of the vector (the groups are ordered so that each variant extends the last).

| group | what it is | given to |
|---|---|---|
| `global` | resources, machine status, recent outcomes, prices, which signal groups the environment exposes | every variant |
| `core` | per slot: is there an objective, its value, time left, reported progress, descriptor, status, repeat key, confirmation | every variant |
| `hist` | per slot: how often each kind of machine was tried on THIS objective and how often it failed (the controller's own history, kept by the runtime) | `hist`, `full` |
| `class` | per slot: the runtime's running estimate, from consequences, that cheap and strong machines work on this CLASS of task, and whether a skill exists | `full` |
| `oracle` | **privileged**: the hidden kind of each objective | only the `oracle` variant, to measure what that information is worth; never a controller that is claimed to be blind |

<!-- generated:features -->
| # | input | range | group | meaning |
|---|---|---|---|---|
| 0 | `tokensLeft` | [0, 1] | global | share of the token budget left |
| 1 | `timeLeft` | [0, 1] | global | share of the time left |
| 2 | `ctxFill` | [0, 1] | global | how full the context is |
| 3 | `quotaLeft` | [0, 1] | global | share of the strong-call quota left in this window |
| 4 | `upTool` | [0, 1] | global | the local tool is up |
| 5 | `upFast` | [0, 1] | global | fast models are up |
| 6 | `upStrong` | [0, 1] | global | strong models are up |
| 7 | `freeAgents` | [0, 1] | global | share of helper agents free |
| 8 | `backlog` | [0, 1] | global | tasks waiting for a slot |
| 9 | `failRate` | [0, 1] | global | recent share of orders that failed |
| 10 | `consecFails` | [0, 1] | global | failures in a row, over 3 |
| 11 | `lastResult` | [-1, 1] | global | -1 the last order failed or was refused, 0 nothing, 1 it worked |
| 12 | `lastInvalid` | [0, 1] | global | the last order was refused |
| 13 | `bounce` | [0, 1] | global | a finished result has recently come back as defective |
| 14 | `routines` | [0, 1] | global | routines running, over 2 |
| 15 | `skills` | [0, 1] | global | skills learned, over 4 |
| 16 | `cacheFill` | [0, 1] | global | results kept, over 4 |
| 17 | `priceFast` | [0, 1] | global | what a fast call costs now |
| 18 | `priceStrong` | [0, 1] | global | what a strong call costs now |
| 19 | `priceAgent` | [0, 1] | global | what an agent costs now |
| 20 | `haveValue` | [0, 1] | global | the environment exposes objective values |
| 21 | `haveScale` | [0, 1] | global | it exposes the task descriptor |
| 22 | `haveProgress` | [0, 1] | global | it exposes progress |
| 23 | `havePrice` | [0, 1] | global | it exposes prices |
| 24 | `present0` | [0, 1] | core | an objective is in the slot |
| 25 | `value0` | [0, 1] | core | what it is worth (1-3, over 3) |
| 26 | `slack0` | [0, 1] | core | time to its deadline, over 40 |
| 27 | `progress0` | [0, 1] | core | reported progress (may be noisy or false) |
| 28 | `scale0` | [0, 1] | core | an observable task descriptor (noisy; correlated with how big the work is) |
| 29 | `status0` | [-1, 1] | core | -1 blocked, 0 open, .33 something in flight, .66 finished, 1 verified |
| 30 | `repeat0` | [0, 1] | core | 0 new task, .5 seen before, 1 a kept result exists |
| 31 | `confirmed0` | [0, 1] | core | the person confirmed it is possible |
| 32 | `present1` | [0, 1] | core | an objective is in the slot |
| 33 | `value1` | [0, 1] | core | what it is worth (1-3, over 3) |
| 34 | `slack1` | [0, 1] | core | time to its deadline, over 40 |
| 35 | `progress1` | [0, 1] | core | reported progress (may be noisy or false) |
| 36 | `scale1` | [0, 1] | core | an observable task descriptor (noisy; correlated with how big the work is) |
| 37 | `status1` | [-1, 1] | core | -1 blocked, 0 open, .33 something in flight, .66 finished, 1 verified |
| 38 | `repeat1` | [0, 1] | core | 0 new task, .5 seen before, 1 a kept result exists |
| 39 | `confirmed1` | [0, 1] | core | the person confirmed it is possible |
| 40 | `present2` | [0, 1] | core | an objective is in the slot |
| 41 | `value2` | [0, 1] | core | what it is worth (1-3, over 3) |
| 42 | `slack2` | [0, 1] | core | time to its deadline, over 40 |
| 43 | `progress2` | [0, 1] | core | reported progress (may be noisy or false) |
| 44 | `scale2` | [0, 1] | core | an observable task descriptor (noisy; correlated with how big the work is) |
| 45 | `status2` | [-1, 1] | core | -1 blocked, 0 open, .33 something in flight, .66 finished, 1 verified |
| 46 | `repeat2` | [0, 1] | core | 0 new task, .5 seen before, 1 a kept result exists |
| 47 | `confirmed2` | [0, 1] | core | the person confirmed it is possible |
| 48 | `cheapTried0` | [0, 1] | hist | times the tool or a fast call was tried here, over 3 |
| 49 | `cheapFail0` | [0, 1] | hist | of which failed |
| 50 | `strongTried0` | [0, 1] | hist | strong calls here |
| 51 | `strongFail0` | [0, 1] | hist | of which failed |
| 52 | `agentTried0` | [0, 1] | hist | agent attempts here |
| 53 | `agentFail0` | [0, 1] | hist | of which failed |
| 54 | `cheapTried1` | [0, 1] | hist | times the tool or a fast call was tried here, over 3 |
| 55 | `cheapFail1` | [0, 1] | hist | of which failed |
| 56 | `strongTried1` | [0, 1] | hist | strong calls here |
| 57 | `strongFail1` | [0, 1] | hist | of which failed |
| 58 | `agentTried1` | [0, 1] | hist | agent attempts here |
| 59 | `agentFail1` | [0, 1] | hist | of which failed |
| 60 | `cheapTried2` | [0, 1] | hist | times the tool or a fast call was tried here, over 3 |
| 61 | `cheapFail2` | [0, 1] | hist | of which failed |
| 62 | `strongTried2` | [0, 1] | hist | strong calls here |
| 63 | `strongFail2` | [0, 1] | hist | of which failed |
| 64 | `agentTried2` | [0, 1] | hist | agent attempts here |
| 65 | `agentFail2` | [0, 1] | hist | of which failed |
| 66 | `clsCheap0` | [0, 1] | class | the runtime's running estimate that cheap machines work on this CLASS of task |
| 67 | `clsStrong0` | [0, 1] | class | the same for strong ones |
| 68 | `skill0` | [0, 1] | class | a skill exists for this class |
| 69 | `clsCheap1` | [0, 1] | class | the runtime's running estimate that cheap machines work on this CLASS of task |
| 70 | `clsStrong1` | [0, 1] | class | the same for strong ones |
| 71 | `skill1` | [0, 1] | class | a skill exists for this class |
| 72 | `clsCheap2` | [0, 1] | class | the runtime's running estimate that cheap machines work on this CLASS of task |
| 73 | `clsStrong2` | [0, 1] | class | the same for strong ones |
| 74 | `skill2` | [0, 1] | class | a skill exists for this class |
<!-- /generated:features -->

## Missingness

A signal the environment does not expose is **not** replaced by a plausible default. The four `have*` inputs say which groups are being exposed now; a withheld group is 0 and its flag is 0. Partial-observability levels (4 and up) withhold value, progress and prices on some episodes. The real-harness adapter marks every input as measured, derived, assumed or missing, and puts nothing in a missing one.

**A gap this audit found in the protocol itself:** the machines' availability (`upTool`, `upFast`, `upStrong`), the quota and the context are plain inputs with no availability flag, so a real harness that cannot report them has to be "assumed up". That is a misleading default the protocol allows. Fixing it is a protocol version 2 (retraining needed); it is listed as a blocker for the real harness in `PRODUCTION_EQUIVALENCE.md`.

## What no input contains

No model output, no model score, no label from a teacher, no field of the hidden state. `descriptor` (`scale`) is a noisy number the environment attaches to a task at its creation, correlated with how large the work is; the class tag is correct only part of the time (and its meaning is a fresh secret each episode); the repeat key says "seen before". These are things a harness can observe about a task without understanding it.

## What the experiment found it needed

`RESULTS.md` compares the groups directly (core only, with own history, with per-class estimates, with the privileged oracle): the **minimum sensory information** question of the mission.
