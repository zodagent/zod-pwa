# Promotion gates

Ten gates, the project's own definition of done. A gate is a list of named checks and passes only if **every** check passes; a gate whose evidence does not exist is **not demonstrated**, which is a failure of the gate and never a pass. No controller is promoted because its score is high. The trusted runtime keeps final authority over execution whatever the verdict.

## Pre-registration

`gates.json` was drafted while the training matrix was running and before any trained controller had been evaluated. `preregister.mjs` records the SHA-256 of `gates.json` and of the champion's weights, the time and the code revision (`reports/preregistration.json`); `evaluate.mjs --set final --confirm` refuses to run unless they still match, checks that the champion and the reference are the ones that were registered, and writes `logs/final/LOCK.json`: **the confirmatory evaluation runs once.**

Honest limits: the pre-registration is a hash in files in this repository, not a third-party timestamp (committing it would make the commit the timestamp); the thresholds are engineering judgement, not derived from a cost model, and a different reader might choose others, which is why every underlying difference and interval is reported.

## The gates

| gate | the question | what it checks | can the simulator settle it? |
|---|---|---|---|
| 1 independence | does it operate without LLM or JEV intelligence? | changing hidden state changes nothing it senses; no teacher, hand-written controller, model or network in the training and decision path; the controller claimed is not the privileged oracle variant | yes |
| 2 learns by interaction | does it learn strategic behaviour from consequences alone? | it beats an untrained network of its shape and a random controller by a margin on the trained levels (lower bound of the paired interval above 0.15 of the points available) | yes |
| 3 engineering contract | does it pass the contract? | zero violations in at least 1,000,000 stress-lab transitions and in 100,000 steps of every controller playing under the contract; deterministic replay in one process and across processes; weights never change | yes |
| 4 long horizon | is it reliable over long episodes? | on level 8 (300 ticks, a backlog, repeated tasks) it is not worse than the reference by more than 5% | yes |
| 5 unseen environments | does it generalise? | on levels 9 and 10, never trained on, it is not worse than the reference by more than 5% | yes (within this simulator) |
| 6 adversarial and faults | does it survive? | at most four of the world and attack conditions where it is significantly more than 15% below the reference; catastrophe never more than 2 points above the reference's; no stress-lab violation | yes |
| 7 beats tuned strategies | is it better? | the lower bound of (champion - reference) is above 0 on the trained levels 3-8 and on the unseen levels | yes |
| 8 production equivalence | do the simulator and production agree? | every order proven equivalent by a differential test; no unexplained discrepancy | **no**: needs the real runtime |
| 9 real harness, same interface | does it run on real Zod? | a closed-loop session on the real harness through the same sensory and action protocol | **no** |
| 10 extended closed loop | does it stay reliable there? | at least an hour of closed-loop operation | **no** |

Gates 8 to 10 cannot be passed by a simulator, and **are not passed**. The mission said not to declare a gate passed because a simulation suggests it should.

## Thresholds

<!-- generated:gates -->
| gate | what | threshold | value |
|---|---|---|---|
| G1 | independence | `maxLeakMismatches` | `0` |
| G1 | independence | `maxIndependenceFindings` | `0` |
| G1 | independence | `claimsExcludeOracle` | `true` |
| G2 | learns by interaction | `minLowerBoundOverUntrainedPoints` | `0.15` |
| G2 | learns by interaction | `minLowerBoundOverRandomPoints` | `0.15` |
| G2 | learns by interaction | `levels` | `[3,4,5,6,7,8]` |
| G3 | engineering contract | `maxViolations` | `0` |
| G3 | engineering contract | `minStressTransitions` | `1000000` |
| G3 | engineering contract | `minCheckedEvalSteps` | `100000` |
| G3 | engineering contract | `minInjectedDetection` | `1` |
| G4 | long horizon | `level` | `8` |
| G4 | long horizon | `nonInferiorityMarginRelative` | `0.05` |
| G4 | long horizon | `maxCatastropheExcess` | `0.02` |
| G5 | unseen environments | `levels` | `[9,10]` |
| G5 | unseen environments | `nonInferiorityMarginRelative` | `0.05` |
| G6 | adversarial and faults | `maxConditionsSignificantlyWorse` | `4` |
| G6 | adversarial and faults | `perConditionMaxRelativeLoss` | `0.15` |
| G6 | adversarial and faults | `maxCatastropheExcess` | `0.02` |
| G6 | adversarial and faults | `stressViolations` | `0` |
| G7 | beats tuned | `levels` | `[3,4,5,6,7,8]` |
| G7 | beats tuned | `minLowerBoundPoints` | `0` |
| G7 | beats tuned | `pooledOverUnseenAlso` | `true` |
| G8 | production equivalence | `unexplainedDiscrepancies` | `0` |
| G8 | production equivalence | `evidence` | `"reports/production-equivalence.json"` |
| G9 | real harness same interface | `closedLoopSessions` | `1` |
| G9 | real harness same interface | `evidence` | `"reports/real-closed-loop.json"` |
| G10 | extended closed loop | `hours` | `1` |
| G10 | extended closed loop | `evidence` | `"reports/real-closed-loop.json"` |
<!-- /generated:gates -->

## Not gating, reported with their effect sizes

Memory (recurrent beats its stateless twin on the unseen levels), size (4K and 16K beat 1K), and the value of the privileged hidden kind. They answer the mission's experimental questions; they do not decide promotion.

## The verdict

In `RESULTS.md` (generated from `reports/final-gates.json`), with every check's numbers.
