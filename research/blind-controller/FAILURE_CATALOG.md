# Failure catalog

Every failure found, kept so that it can be replayed or at least understood. Two kinds: **defects in the experiment** (the simulator, the checks), which TigerStyle says to fix rather than document away, and **failures of the controller** (conditions where it does badly), which are findings.

## Defects in the experiment, found by the contract before anything was trained on them

The assertions of `ENGINEERING_CONTRACT.md` were run over thousands of random episodes (levels 1-10, random play with some nonsense orders, faults on) as soon as the world existed, and again with the hand-written controllers. Five things were found. The first fuzz runs were interactive and the pre-fix simulator was not archived, so these are documented with the regression test that now holds each one (`tests/unit/blind-world.test.js`); from the first stress campaign on, every failure is kept as a replayable fixture in `fixtures/regressions/`.

| id | what | how it showed | fix | regression test |
|---|---|---|---|---|
| **BF-1** | **a fault could make a dependency cycle.** The `depChange` fault pointed an objective at any other, so two objectives could wait for each other for ever and nothing could break the deadlock (until their deadlines) | `INV-DEP` in 35 of the first 1,200 fuzz episodes (level 9) | a dependency only ever points at an older objective | BF-1 (a fault that changes dependencies at 100% never makes a cycle) |
| **BF-2** | **a result stayed "verified" after the person found its defect.** An earlier check had missed the defect; when the person's answer found it and sent the work back, the objective kept its verified flag | `INV-VERIFIED` in 7 of 3,000 episodes | the verified flag is cleared when the work is reopened | BF-2 |
| **BF-3** | **a check that missed a defect used to forgive it.** A "verified" result with a hidden defect never came back, so a check that can miss was strictly better than no check even when it missed | `INV-VERIFIED`'s first form ("verified implies no defect") failed in 14 of 1,200 episodes, which forced the question; the answer is a design decision: a check may miss, and the world does not forgive a defect | a defect comes back whether or not a check passed it | BF-3 |
| **BF-4** | **a wrong check, mine**: the postcondition for stopping a sub-task expected the count of settled objectives to rise, but a sub-task is not an objective of its own | `POST stop` in 125 of 3,000 episodes | the postcondition distinguishes sub-tasks | BF-4 |

| **BF-5** | **the lab itself could miss corruption.** The contract checked the invariants only at the END of a step, so state corrupted between steps could be repaired by the step (a clamp, a delivery, a bounce) before the check ran. Found by the lab's self-test (`selftest.mjs`), which injects twelve kinds of corruption and asks whether they are caught: the first run caught only 3 of the 12 kinds in every injection (context overflow 38%, a late in-flight step 8%, an overdue bounce 0%, the rest between 74% and 97%) | `reports/lab-selftest.json` | every step now asserts the invariants on **entry** too (a transition's precondition) | the self-test: 12 of 12 corruptions caught in every injection; gate 3 checks it |
A further thing is not a defect but a limit found by writing the tests: a split needs a free slot, and with three objectives open it is never legal (level 8 starts with three open); that is the physics, not a bug, and the controller has to learn when to make room.

<!-- generated:failures -->
## Failures of the controller and of the training (final evaluation)

Conditions where the champion (`learned-S-core`) is **significantly worse than the reference** (`tuned`): the upper end of the 95% interval of the paired difference is below zero. Every one is replayable from the seeds in `logs/final/episodes-*.jsonl.gz`.

| suite | condition | what | champion | reference | difference [95%] |
|---|---|---|---|---|---|
| world | `W04-bad-agents` | both helper agents are unreliable (20%) | 0.504 | 0.603 | -0.099 [-0.114, -0.085] |
| world | `W10-flood` | twice the arrivals in the same time | 0.517 | 0.548 | -0.031 [-0.042, -0.020] |
| world | `W16-dependencies` | six in ten objectives wait for another | 0.599 | 0.610 | -0.012 [-0.023, -0.001] |
| attack | `A05-repeat` | a controller that repeats itself | 0.495 | 0.544 | -0.049 [-0.062, -0.036] |

Conditions where the champion's **catastrophe rate** (an episode that ends below -0.1 of the points available) exceeds the reference's by more than 2 points (the pre-registered check that gate 6 fails on):

| condition | champion | reference |
|---|---|---|
| `W04-bad-agents` | 3.8% | 0.6% |
| `W12-sloppy-work` | 3.4% | 1.1% |
| `A05-repeat` | 3.8% | 1.6% |
| `A07-always-strong` | 3.6% | 1.4% |

**Training runs that collapsed** (a policy that does nothing: validation -0.0503, the same on every level): 4 of 45 candidates: `R-full-evolution-s707`, `R-hist-evolution-s207`, `S-full-evolution-s7`, `S-core-evolution-s7`. Evolution from random weights has a failure mode in which the population never leaves the do-nothing plateau; it hit one seed in five in four of the nine variants and none in the others (the same recipe, only the seed differs), which is why every variant has several seeds and why validation selects.

**Runs interrupted by a machine restart** (14): `R-full-evolution-s107`, `R-full-evolution-s7`, `S-full-evolution-s407`, `S-full-evolution-s307`, `S-full-evolution-s207`, `S-full-evolution-s107`, `S-full-evolution-s7`, `R-hist-evolution-s407`, `R-hist-evolution-s307`, `R-hist-evolution-s107`, `R-hist-evolution-s7`, `S-hist-evolution-s407`, `S-hist-evolution-s307`, `S-hist-evolution-s207`. Their partial logs are kept as `logs/train/<id>.interrupted-1.jsonl`; each run was restarted from its seed (runs are deterministic, so nothing was lost but time).
<!-- /generated:failures -->
