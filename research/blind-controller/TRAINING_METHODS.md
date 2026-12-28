# Training methods

**Teacher-free by construction.** The only information a controller is trained on is the points of the episodes it plays. Training starts from random weights, uses no imitation, no hand-written controller (not even to scale the fitness: fitness is points over the points available in the scenario), no model and no network. A test scans the training path for any of them. Hand-written controllers exist only as competitors and test references, and one of them (`tuned`) is searched with comparable effort to give the learned controllers a fair opponent.

## The method

An evolution strategy (mirrored sampling): 64 candidates (32 mirrored pairs) each play the same 24 scenarios in a generation, rank-shaped fitness, sigma 0.08, from random weights, in four curriculum stages (levels 1-2, 1-4, 1-6, 1-8; 60, 90, 120 and 180 generations; 450 in all, 691,200 episodes). The ablation `evolution-flat` trains on all eight levels from the start for the same number of generations. All training scenarios come from the train residue class (seeds that are multiples of 3) and are never evaluated.

## What is compared

**Memory and senses.** Identical architecture family and parameter budget (at most 1,000 trainable weights; the widest hidden layer that fits), identical recipe and seeds, differing only in what the controller senses and whether it has a hidden state:

<!-- generated:variants -->
| variant | senses | memory | inputs | hidden units | trainable weights |
|---|---|---|---|---|---|
| S-core | `core` (global + core) | none | 48 | 13 | 931 |
| R-core | `core` (global + core) | recurrent | 48 | 11 | 912 |
| S-hist | `hist` (global + core + hist) | none | 66 | 11 | 989 |
| R-hist | `hist` (global + core + hist) | recurrent | 66 | 9 | 894 |
| S-full | `full` (global + core + hist + class) | none | 75 | 10 | 991 |
| R-full | `full` (global + core + hist + class) | recurrent | 75 | 9 | 975 |
| R-oracle | `oracle` (global + core + hist + class + oracle) | recurrent | 90 | 8 | 981 |
| R-full-4K | `full` (global + core + hist + class) | recurrent | 75 | 31 | 3989 |
| R-full-16K | `full` (global + core + hist + class) | recurrent | 75 | 86 | 15759 |
<!-- /generated:variants -->

- `S-core` vs `R-core`: does recurrent memory help when the runtime gives the controller no history at all? (The test the mission asked for: feedback only, with and without memory.)
- `S-hist` vs `R-hist`, `S-full` vs `R-full`: does memory still help when the runtime keeps the controller's own history for it?
- `R-core` vs `R-hist` vs `R-full`: how much sensory information does reliable control need? (Question 15.)
- `R-oracle` (privileged: it reads the hidden kind) vs `R-full`: what that information is worth. Never a claim about a blind controller.
- `R-full` vs `R-full-4K` vs `R-full-16K`: does size matter, at the same recipe?
- `evolution` vs `evolution-flat`: does the curriculum matter?

<!-- generated:runs -->
| variant | method | seeds | generation scale |
|---|---|---|---|
| S-core | evolution | 7, 107, 207, 307, 407 | 1 |
| R-core | evolution | 7, 107, 207, 307, 407 | 1 |
| S-hist | evolution | 7, 107, 207, 307, 407 | 1 |
| R-hist | evolution | 7, 107, 207, 307, 407 | 1 |
| S-full | evolution | 7, 107, 207, 307, 407 | 1 |
| R-full | evolution | 7, 107, 207, 307, 407, 507, 607, 707 | 1 |
| R-full | evolution-flat | 7, 107, 207 | 1 |
| R-oracle | evolution | 7, 107, 207 | 1 |
| R-full-4K | evolution | 7, 107, 207 | 1 |
| R-full-16K | evolution | 7, 107, 207 | 1 |
<!-- /generated:runs -->

## Selection

The champion is chosen by a rule written before the runs: **the non-oracle evolution candidate at the 1,000-weight budget with the highest score on the validation scenarios**, whatever its variant or seed. The best candidate of each variant is chosen the same way. Choosing the best of many noisy candidates inflates its validation score; the final evaluation does not share that bias, and the report shows how much of the champion's edge is that.

## Not done

Policy gradient, population-based training, self-play between learned controllers, and online adaptation were **not run** (and the last is excluded on purpose: the authority boundary, determinism and reproducibility all assume frozen weights). Evolution from random weights is the only method here; the comparison between methods that the mission lists remains open. See `EXPERIMENT_NOTES.md`.
