# Training methods

Everything trains on the **train** split only (scenario seeds that are multiples of 3), on levels 1 to 7. Level 8 (unseen) and the validation and test splits are never trained on. The generator throws if a seed is used for the wrong split. Every run, generation, round and candidate is written to `logs/train/<run>.jsonl`; every candidate is a checkpoint in `checkpoints/`, whether or not it was good. A run that fails is kept in `logs/train-all.jsonl` and is never retried silently.

Training runs in parallel from a frozen copy of the source (`train-all.mjs`), so editing the repository while it runs cannot change what is trained. Every candidate records the code revision (git commit, whether the tree was dirty, and a hash of every source file the simulator and controllers are made of), its configuration, its seed and the hash of its weights.

## Architectures

<!-- generated:archs -->
| name | hidden units | recurrent |
|---|---|---|
| 1K | 13 | yes |
| 1K-stateless | 16 | no (stateless control) |
| 4K | 40 | yes |
| 16K | 101 | yes |
<!-- /generated:archs -->

Activation: hard clip; weights are one flat vector (input, recurrent, bias per hidden unit, then output weights and bias), rounded to six decimals when saved, and **what is evaluated is the rounded vector that is saved**. The trainable count is computed from the vector: a stateless network does not use its recurrent block, which is not counted.

## Methods

| method | what it is |
|---|---|
| `evolution` | **evolution from scratch in curriculum stages.** An evolution strategy with mirrored sampling: 64 candidates (32 mirrored pairs), each playing the same 24 episodes in a generation, rank-shaped fitness, sigma 0.08, from random weights. Fitness is episode reward divided by the default heuristic's reward on that level (so a long level does not dominate). Stages: levels 1-3 for 100 generations, 1-5 for 150, 1-7 for 250 (500 in all; 768,000 episodes). |
| `evolution-flat` | the same, all of levels 1-7 from the first generation, 500 generations: the ablation of the curriculum. |
| `evolution-long` | the curriculum at three times the generations (1,500): is more search better, or not? |
| `reinforce` | **policy gradient** (REINFORCE) from random weights: 400 iterations of a batch of 42 sampled episodes, discount 0.97, advantage normalised per level, Adam, learning rate 0.003. |
| `hybrid` | **imitation, then evolution, then policy gradient**, each stage saved as its own candidate: (1) imitation of the reference hand-written controller by backpropagation through time with DAgger (8 rounds of 70 training scenarios, the learner and the teacher mixed 50/50, 150 Adam steps per round, label smoothing); (2) evolution from those weights (sigma 0.03, curriculum stages); (3) REINFORCE from the result (300 iterations, learning rate 0.002). The imitation-only candidate is the "imitation" method. |

<!-- generated:runs -->
| architecture | trainable weights (approx.) | method | seeds | generation scale |
|---|---|---|---|---|
| 1K | 954 | evolution | 7, 107, 207, 307, 407, 507, 607, 707 | 1 |
| 1K | 954 | evolution-flat | 7, 107, 207, 307, 407 | 1 |
| 1K | 954 | hybrid | 7, 107, 207, 307, 407 | 1 |
| 1K | 954 | reinforce | 7, 107, 207, 307, 407 | 1 |
| 1K | 954 | evolution-long | 7, 107, 207 | 3 |
| 1K-stateless | 962 | evolution | 7, 107, 207, 307, 407 | 1 |
| 4K | 3978 | evolution | 7, 107, 207, 307, 407 | 1 |
| 16K | 16178 | evolution | 7, 107, 207, 307, 407 | 1 |
| 16K | 16178 | evolution-long | 7, 107, 207 | 3 |
<!-- /generated:runs -->

## The comparison, and what it can and cannot show

- Methods are compared on the **validation** scenarios (never trained on, never the final test), with several seeds per method, so the spread across seeds is the stability measure. The candidate of each architecture that goes forward is the one with the highest validation score, by a rule written before the runs (`select.mjs`). Choosing the best of many noisy candidates inflates its validation score; the final held-out evaluation does not share that bias.
- "Does recurrent memory help?" compares `1K` with `1K-stateless` at the same recipe and number of seeds, on validation (all candidates) and on the final test (the chosen ones).
- "Does size help?" compares 1K, 4K and 16K at the **same recipe** (same generations, same population, same number of seeds). Equal recipe is not equal convergence: a larger network may need more search than a smaller one. `evolution-long` for 1K and 16K is the check on that: if three times the generations moves 16K but not 1K, size and search are confounded in the result and it says so.
- Teacher quality bounds imitation. The teacher is the reference hand-written controller, so an imitation candidate that reaches the teacher has reached the ceiling imitation allows.

## Not done

- **Online adaptation** (changing the weights while deployed) was not run. It is excluded on purpose, not for lack of time: the authority boundary and the determinism and reproducibility gates all assume frozen weights, and there is no protocol here for adapting safely and reproducibly. The recurrent state is the only thing that adapts at run time.
- PPO, actor-critic, model-based planning, offline RL (there are no real logs), league training (the league is an evaluation panel), gated recurrent cells.
