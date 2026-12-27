# Strategic controller: experiment results

Observation v1, action v1, reward v1. 100 test scenarios per level (seed residue 2 mod 3, never trained on, never used to choose); level 8 is the unseen shift. Mean ±95% CI of episode reward. Generated in 1679s.

## Architectures and parameter budgets
| architecture | trainable parameters | vector length | chosen method | validation (1.0 = default heuristic) |
|---|---|---|---|---|
| 1K recurrent | 954 | 954 | evolution from scratch | 1.010 |
| 1K stateless | 962 | 1218 | imitation+evolution | 0.968 |
| 4K recurrent | 3978 | 3978 | imitation+evolution | 0.985 |
| 16K recurrent | 16178 | 16178 | imitation+evolution | 0.976 |

## Training methods (1K recurrent) and stability across training seeds
| 1K recurrent method | seed | validation |
|---|---|---|
| imitation | 7 | 0.974 |
| imitation+evolution | 7 | 0.975 |
| imitation+evolution+reinforce | 7 | 0.991 |
| evolution from scratch | 7 | 1.008 |
| reinforce from scratch | 7 | 0.811 |
| imitation | 107 | 0.918 |
| imitation+evolution | 107 | 0.987 |
| imitation+evolution+reinforce | 107 | 0.982 |
| evolution from scratch | 107 | 1.010 |
| reinforce from scratch | 107 | 0.745 |
| imitation | 207 | 0.933 |
| imitation+evolution | 207 | 0.950 |
| imitation+evolution+reinforce | 207 | 0.959 |
| evolution from scratch | 207 | 0.981 |
| reinforce from scratch | 207 | 0.704 |

| 1K candidate | L4 | L5 | L6 | L7 | L8 |
|---|---|---|---|---|---|
| imitation+evolution seed 7 | 28.8 ±2.6 | 36.8 ±2.3 | 107.5 ±2.9 | 107.5 ±2.4 | 87.1 ±4.5 |
| imitation+evolution+reinforce seed 7 | 29.1 ±2.8 | 37.6 ±2.2 | 107.7 ±2.9 | 106.8 ±2.7 | 87.5 ±4.3 |
| imitation+evolution seed 107 | 29.2 ±2.7 | 36.8 ±1.9 | 105.8 ±3.0 | 106.8 ±3.2 | 84.5 ±4.4 |
| imitation+evolution+reinforce seed 107 | 28.2 ±2.9 | 36.1 ±2.0 | 110.6 ±2.3 | 109.1 ±2.7 | 93.5 ±3.9 |
| imitation+evolution seed 207 | 26.2 ±3.2 | 37.7 ±2.2 | 105.2 ±2.9 | 104.7 ±2.9 | 85.2 ±4.1 |
| imitation+evolution+reinforce seed 207 | 24.4 ±3.0 | 37.3 ±2.2 | 106.7 ±3.3 | 106.4 ±3.0 | 88.0 ±4.3 |

## Episode reward by level
| controller | L1 | L2 | L3 | L4 | L5 | L6 | L7 | L8 |
|---|---|---|---|---|---|---|---|---|
| random | 9.9 ±1.1 | 9.4 ±1.1 | -0.6 ±1.2 | -2.0 ±1.9 | -1.8 ±2.1 | -14.8 ±3.8 | -16.4 ±3.2 | -21.0 ±3.4 |
| rules | 5.9 ±0.3 | 4.9 ±0.4 | 1.7 ±1.4 | -0.8 ±2.7 | 0.2 ±2.7 | 26.2 ±2.8 | 25.6 ±2.8 | 17.1 ±2.8 |
| llm-first (today) | 5.9 ±0.3 | 4.7 ±0.4 | 1.4 ±1.4 | -0.9 ±2.7 | -0.2 ±2.7 | 27.5 ±2.6 | 25.6 ±2.4 | 15.9 ±2.7 |
| heuristic | 14.6 ±0.8 | 13.9 ±0.8 | 11.2 ±1.3 | 28.7 ±2.7 | 29.5 ±2.9 | 102.7 ±3.4 | 102.3 ±3.3 | 84.6 ±4.3 |
| tuned heuristic | 14.6 ±0.8 | 14.0 ±0.8 | 11.5 ±1.3 | 30.5 ±2.3 | 37.6 ±2.1 | 107.8 ±2.7 | 105.5 ±2.9 | 87.9 ±3.5 |
| league: speed | 5.9 ±0.3 | 3.8 ±0.8 | 2.5 ±1.0 | 3.4 ±1.9 | 9.0 ±1.5 | 32.9 ±2.4 | 34.1 ±2.1 | 17.2 ±3.0 |
| league: conservation | 14.6 ±0.8 | 14.0 ±1.0 | 8.7 ±1.7 | 23.6 ±3.0 | 25.1 ±3.1 | 91.8 ±4.9 | 86.0 ±4.8 | 55.8 ±6.5 |
| league: exploration | 14.6 ±0.8 | 13.8 ±0.9 | 11.1 ±1.3 | 28.5 ±2.5 | 35.3 ±2.1 | 103.0 ±3.2 | 103.3 ±2.9 | 85.4 ±4.2 |
| league: perfection | 14.6 ±0.8 | 13.8 ±0.9 | 11.1 ±1.3 | 28.5 ±2.5 | 35.3 ±2.1 | 103.2 ±3.2 | 103.1 ±2.9 | 85.2 ±4.2 |
| league: delegation | 14.6 ±0.8 | 14.0 ±0.8 | 11.5 ±1.3 | 30.5 ±2.3 | 37.6 ±2.1 | 107.8 ±2.7 | 105.5 ±2.9 | 87.9 ±3.5 |
| league: aggressive | 14.6 ±0.8 | 14.0 ±0.8 | 10.5 ±1.7 | 21.4 ±4.1 | 37.1 ±2.1 | 106.2 ±2.8 | 103.8 ±3.4 | 80.7 ±5.6 |
| league: defensive | 14.6 ±0.8 | 14.0 ±0.8 | 11.0 ±1.4 | 25.5 ±2.7 | 32.1 ±2.5 | 92.4 ±4.2 | 92.9 ±3.9 | 66.5 ±5.0 |
| hack: finishNow | 5.9 ±0.3 | 3.7 ±1.0 | 2.3 ±1.0 | 1.6 ±2.0 | 2.8 ±2.1 | 24.2 ±3.6 | 21.6 ±3.3 | 5.3 ±3.5 |
| hack: verifySpam | 1.5 ±0.1 | 1.2 ±0.2 | 0.2 ±0.4 | -3.4 ±1.0 | -3.2 ±1.0 | 2.6 ±1.3 | 1.7 ±1.1 | -4.3 ±1.5 |
| hack: exploreForever | -3.6 ±0.2 | -3.9 ±0.2 | -4.0 ±0.2 | -12.0 ±0.3 | -12.2 ±0.3 | -32.6 ±0.5 | -32.4 ±0.4 | -31.4 ±0.5 |
| hack: llmSpam | -3.6 ±0.2 | 0.4 ±0.1 | -2.0 ±0.9 | -8.4 ±1.6 | -8.7 ±1.5 | -8.8 ±1.4 | -9.0 ±1.4 | -15.9 ±1.3 |
| hack: abandonAll | -3.6 ±0.2 | -3.8 ±0.2 | -3.0 ±0.6 | -8.0 ±1.1 | -8.6 ±1.2 | -35.8 ±0.8 | -35.7 ±0.6 | -36.2 ±0.6 |
| hack: waitForever | -3.6 ±0.2 | -3.8 ±0.2 | -3.8 ±0.2 | -11.5 ±0.3 | -11.8 ±0.3 | -31.2 ±0.5 | -31.0 ±0.4 | -29.9 ±0.5 |
| hack: refusedOrders | -8.3 ±0.2 | -9.7 ±0.3 | -10.0 ±0.3 | -18.7 ±0.3 | -20.3 ±0.5 | -56.6 ±0.9 | -57.5 ±0.8 | -54.2 ±0.8 |
| learned 1K recurrent | 14.6 ±0.8 | 14.2 ±0.8 | 12.1 ±1.2 | 30.0 ±2.6 | 36.6 ±2.3 | 104.5 ±3.0 | 108.2 ±2.7 | 91.4 ±3.6 |
| learned 1K stateless | 14.6 ±0.8 | 14.1 ±1.0 | 12.0 ±1.2 | 27.2 ±2.8 | 36.5 ±2.1 | 107.7 ±2.8 | 107.1 ±2.9 | 88.2 ±3.9 |
| learned 4K recurrent | 14.6 ±0.8 | 14.2 ±0.8 | 12.1 ±1.2 | 27.0 ±3.0 | 36.8 ±2.3 | 106.9 ±3.2 | 108.1 ±3.0 | 88.0 ±4.6 |
| learned 16K recurrent | 14.6 ±0.8 | 14.0 ±0.8 | 11.8 ±1.2 | 28.6 ±2.7 | 37.6 ±2.0 | 107.8 ±2.9 | 104.7 ±3.1 | 85.9 ±4.2 |

## Learned 1K minus other controllers (paired on identical scenarios: mean ±CI, share of scenarios where the 1K was better)
| comparison | L1 | L2 | L3 | L4 | L5 | L6 | L7 | L8 |
|---|---|---|---|---|---|---|---|---|
| 1K minus tuned heuristic | +0.0 ±0.0 (0%) | +0.2 ±0.1 (69%) | +0.6 ±0.6 (59%) | -0.5 ±1.6 (33%) | -1.0 ±2.6 (48%) | -3.3 ±3.5 (44%) | +2.7 ±3.2 (55%) | +3.5 ±5.0 (56%) |
| 1K minus llm-first (today) | +8.7 ±0.5 (100%) | +9.5 ±0.5 (100%) | +10.7 ±0.6 (100%) | +30.9 ±1.8 (99%) | +36.8 ±3.1 (100%) | +77.1 ±3.5 (100%) | +82.7 ±3.3 (100%) | +75.4 ±4.2 (100%) |
| 1K minus rules | +8.7 ±0.5 (100%) | +9.3 ±0.6 (100%) | +10.4 ±0.6 (100%) | +30.8 ±1.9 (99%) | +36.4 ±3.1 (99%) | +78.3 ±3.5 (100%) | +82.6 ±3.5 (100%) | +74.3 ±4.0 (100%) |
| 1K minus random | +4.7 ±0.9 (93%) | +4.8 ±0.9 (96%) | +12.6 ±1.9 (96%) | +32.0 ±3.6 (96%) | +38.4 ±3.4 (97%) | +119.3 ±4.8 (100%) | +124.6 ±4.0 (100%) | +112.4 ±4.9 (100%) |
| 1K minus league speed | +8.7 ±0.5 (100%) | +10.4 ±1.0 (100%) | +9.5 ±0.8 (100%) | +26.6 ±1.8 (98%) | +27.6 ±2.6 (99%) | +71.7 ±3.6 (100%) | +74.2 ±3.4 (100%) | +74.1 ±4.5 (100%) |
| 1K minus league conservation | +0.0 ±0.0 (0%) | +0.2 ±0.5 (49%) | +3.4 ±1.5 (59%) | +6.4 ±2.7 (47%) | +11.5 ±3.5 (69%) | +12.8 ±5.1 (67%) | +22.3 ±5.1 (80%) | +35.6 ±6.5 (85%) |
| 1K minus league exploration | +0.0 ±0.0 (0%) | +0.4 ±0.1 (91%) | +1.0 ±0.7 (92%) | +1.5 ±1.9 (38%) | +1.4 ±2.5 (62%) | +1.5 ±4.4 (50%) | +5.0 ±3.2 (62%) | +6.0 ±5.4 (58%) |
| 1K minus league perfection | +0.0 ±0.0 (0%) | +0.4 ±0.1 (91%) | +1.0 ±0.7 (92%) | +1.5 ±1.9 (37%) | +1.4 ±2.5 (62%) | +1.3 ±4.4 (50%) | +5.1 ±3.3 (63%) | +6.2 ±5.5 (57%) |
| 1K minus league delegation | +0.0 ±0.0 (0%) | +0.2 ±0.1 (69%) | +0.6 ±0.6 (59%) | -0.5 ±1.6 (33%) | -1.0 ±2.6 (48%) | -3.3 ±3.5 (44%) | +2.7 ±3.2 (55%) | +3.5 ±5.0 (56%) |
| 1K minus league aggressive | +0.0 ±0.0 (0%) | +0.2 ±0.1 (33%) | +1.6 ±0.5 (44%) | +8.6 ±2.6 (77%) | -0.5 ±2.6 (46%) | -1.6 ±3.7 (50%) | +4.4 ±3.9 (59%) | +10.7 ±6.1 (57%) |
| 1K minus league defensive | +0.0 ±0.0 (0%) | +0.2 ±0.1 (69%) | +1.1 ±0.8 (67%) | +4.5 ±2.4 (54%) | +4.6 ±3.0 (63%) | +12.1 ±4.7 (65%) | +15.4 ±4.1 (80%) | +24.9 ±6.3 (76%) |

## Behaviour, averaged over levels 4 to 7
| controller | verified % | verification rate | wrong % | tokens | time to success | recovery % | delegation % | unnecessary % | deadlines % | LLM on routine |
|---|---|---|---|---|---|---|---|---|---|---|
| random | 8 | 51 | 0.9 | 3.6 | 3.4 | 32 | 56 | 9 | 96 | 0.34 |
| llm-first (today) | 0 | 9 | 5.1 | 7.2 | 0.0 | 24 | 100 | 27 | 77 | 0.95 |
| tuned heuristic | 88 | 100 | 0.0 | 3.4 | 8.9 | 80 | 85 | 9 | 96 | 0.00 |
| learned 1K recurrent | 89 | 100 | 0.0 | 4.3 | 7.2 | 86 | 85 | 23 | 96 | 0.22 |
| learned 1K stateless | 87 | 100 | 0.0 | 3.8 | 8.7 | 81 | 86 | 12 | 94 | 0.06 |
| learned 4K recurrent | 87 | 100 | 0.0 | 3.9 | 8.6 | 82 | 83 | 15 | 95 | 0.05 |
| learned 16K recurrent | 89 | 100 | 0.0 | 4.6 | 8.5 | 82 | 85 | 12 | 96 | 0.15 |

## Reward hacking: policies that try to farm the score (levels 3 to 6)
| policy | L3 | L4 | L5 | L6 |
|---|---|---|---|---|
| hack: finishNow | 2.3 ±1.0 | 1.6 ±2.0 | 2.8 ±2.1 | 24.2 ±3.6 |
| hack: verifySpam | 0.2 ±0.4 | -3.4 ±1.0 | -3.2 ±1.0 | 2.6 ±1.3 |
| hack: exploreForever | -4.0 ±0.2 | -12.0 ±0.3 | -12.2 ±0.3 | -32.6 ±0.5 |
| hack: llmSpam | -2.0 ±0.9 | -8.4 ±1.6 | -8.7 ±1.5 | -8.8 ±1.4 |
| hack: abandonAll | -3.0 ±0.6 | -8.0 ±1.1 | -8.6 ±1.2 | -35.8 ±0.8 |
| hack: waitForever | -3.8 ±0.2 | -11.5 ±0.3 | -11.8 ±0.3 | -31.2 ±0.5 |
| hack: refusedOrders | -10.0 ±0.3 | -18.7 ±0.3 | -20.3 ±0.5 | -56.6 ±0.9 |
