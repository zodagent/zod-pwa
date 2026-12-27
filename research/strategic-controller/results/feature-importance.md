# Feature importance of the trained 1K controller

Score on validation scenarios (levels 3, 4, 5, 6, 7, 40 each), as a share of the default heuristic's score: 99.5% with every input; each row sets one input to 0 and shows the points lost. Negative: removing it helped (it is noise to this policy).

## One input at a time
| input | points lost |
|---|---|
| timeLeft | 13.1 |
| consecFails | 6.2 |
| lastResult | 5.6 |
| hint0 | 2.8 |
| urgency0 | 1.6 |
| hint2 | 1.5 |
| hint1 | 1.3 |
| clarity1 | 1.3 |
| progress0 | 1.2 |
| tokensLeft | 1.2 |
| failures0 | 1.0 |
| agentEst0 | 0.7 |
| failRate | 0.6 |
| progress1 | 0.5 |
| agentEst1 | 0.5 |
| status1 | 0.4 |
| urgency2 | 0.4 |
| clarity2 | 0.4 |
| clarity0 | 0.2 |
| llmUp | 0.2 |
| priority0 | 0.2 |
| ctxUtil | 0.1 |
| status2 | 0.1 |
| pending | 0.1 |
| failures2 | 0.1 |
| skills | 0.1 |
| ready | 0.1 |
| notes | 0.0 |
| lastInvalid | 0.0 |
| known2 | 0.0 |
| known1 | -0.1 |
| resolved | -0.1 |
| priority2 | -0.1 |
| known0 | -0.2 |
| urgency1 | -0.2 |
| priority1 | -0.3 |
| failures1 | -0.4 |
| progress2 | -0.6 |
| freeAgents | -0.8 |
| status0 | -0.9 |

## A kind of per-objective input, all three slots together
| inputs | points lost |
|---|---|
| hint (all slots) | 5.7 |
| clarity (all slots) | 2.3 |
| urgency (all slots) | 1.7 |
| progress (all slots) | 1.6 |
| agentEst (all slots) | 1.0 |
| failures (all slots) | 0.4 |
| known (all slots) | -0.2 |
| status (all slots) | -0.4 |
| priority (all slots) | -0.8 |
