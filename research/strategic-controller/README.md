# Strategic controller: a 1,000-weight player for the harness

The controller is the player. JEV (a decision model) and LLMs are resources it may buy. This directory holds the research, the engineering contract, the experiment, the logs and the measured results; the code is in `src/client/runtime/micro/strategy/` (the simulator, the controllers, the contract, the runtime boundary, the shadow adapter) and `buildScripts/strategy/` (the experiment).

**No real language model is used anywhere in the experiment.** The large model and the decision model are tables of probabilities and prices in a simulation. Nothing here measures real Zod use.

## Start here

| File | What it is |
|---|---|
| [RESULTS.md](RESULTS.md) | the numbers, generated from the reports (each table names its source file) |
| [EXPERIMENT_NOTES.md](EXPERIMENT_NOTES.md) | the final report: the ten questions answered, measured vs hypothesis vs unknown |
| [FAILURE_CATALOG.md](FAILURE_CATALOG.md) | every failure found, as a counterexample (simulator defects fixed, conditions where the controller loses) |
| [PROMOTION_GATES.md](PROMOTION_GATES.md) | the eight pre-registered gates and the verdict |
| [REPRODUCIBILITY.md](REPRODUCIBILITY.md) | how to rerun everything; what does and does not reproduce |

## The experiment, in the order it was done

| File | What it is |
|---|---|
| [ENGINEERING_CONTRACT.md](ENGINEERING_CONTRACT.md) | TigerStyle applied: schemas, per-operation pre/postconditions, invariants, limits, failure behaviour |
| [EXPERIMENT_DESIGN.md](EXPERIMENT_DESIGN.md) | question, hypotheses, protocol, seed ledger, statistics, metric definitions |
| [SCENARIO_SPEC.md](SCENARIO_SPEC.md) | the game: every assumed rate, price and reward |
| [BASELINES.md](BASELINES.md) | the competitors, and how honest the panel is |
| [TRAINING_METHODS.md](TRAINING_METHODS.md) | imitation, evolution (curriculum, flat, long), policy gradient, hybrid |
| [ADVERSARIAL_TESTS.md](ADVERSARIAL_TESTS.md) | the sixteen risks, the hostile worlds, the attacks, the score-farming policies |
| [GENERALIZATION.md](GENERALIZATION.md) | 31 variants, the mechanism swaps, presentation invariance |
| [REAL_HARNESS_ADAPTER.md](REAL_HARNESS_ADAPTER.md) | the shadow-mode adapter on the real harness code, and the instrumentation gap |

## Evidence

| Folder | What is in it |
|---|---|
| `logs/train/` | one JSONL per training run: every generation, every candidate (and the stdout of each run) |
| `logs/tune/tune.jsonl` | every setting of the hand-written baseline that was tried, and its score |
| `logs/final/`, `logs/dev/` | per-episode results (`episodes-*.jsonl.gz`: `zcat` reads them) and the run header; `final/LOCK.json` is the lock on the confirmatory evaluation |
| `logs/shadow/shadow.jsonl` | the shadow-mode records on the real harness code |
| `logs/counterexamples/` | the simulator defects, replayed |
| `logs/preregistration.jsonl`, `logs/selection.jsonl` | the freeze and the choice of champion |
| `checkpoints/` | **every** candidate (weights, shape, configuration, validation score, hash), the chosen ones in `selected.json`, the reference in `reference.json` |
| `reports/` | the aggregates behind every table |
| `gates.json` | the pre-registered thresholds |
| `legacy/` | the simulator as it was before the three defects were fixed |
| `results/` | the **earlier** lab's outputs (kept as history; produced with the buggy simulator and superseded by `reports/`) |

## Code map (`src/client/runtime/micro/strategy/`)

| File | Role |
|---|---|
| `schema.js` | observation v1, action v1, reward components, parameter counting, bounds and validators |
| `sim.js` | the game: objectives, resources, outages, agents, skills, memory, verification; deterministic and replayable; opt-in hostile features (misleading checks, poisoned notes, shocks, mechanism changes) off by default |
| `contract.js` | the invariants and per-operation postconditions, `checkedStep`, episode fingerprints, the operation table |
| `metrics.js`, `measures.js` | the definition of every metric, and its computation |
| `scenarios.js`, `variants.js` | the eight-level curriculum with its seed-checked splits; 31 generalization variants and 10 hostile worlds |
| `policies.js`, `competitors.js`, `adversary.js` | the hand-written controllers and the panel, the attacks on what a controller sees and says, more score-farming policies |
| `net-policy.js`, `learn.js`, `bench.js` | the learned controller as a policy; training; paired statistics, bootstrap intervals |
| `runtime.js`, `shadow.js` | the authority and shadow mode; the adapter to the real harness |
| `pack.js` | the controller promoted by the earlier lab (superseded; see `checkpoints/selected.json`) |

## Reproduce

```bash
bun test tests/unit/strategy-contract.test.js tests/unit/strategy.test.js tests/unit/strategy-shadow.test.js
bun run buildScripts/strategy/train-all.mjs && bun run buildScripts/strategy/select.mjs
bun run buildScripts/strategy/evaluate.mjs --set dev      # exploratory
bun run buildScripts/strategy/preregister.mjs             # freeze
bun run buildScripts/strategy/evaluate.mjs --set final --confirm
bun run buildScripts/strategy/reproduce.mjs && bun run buildScripts/strategy/gates.mjs --set final && bun run buildScripts/strategy/report.mjs
```

More in `REPRODUCIBILITY.md`.

> **Direction changed.** This is the first ("assisted") experiment: its controller is given a classification of each objective (`hint`, `known`, `clarity`) that a decision model would supply in the real harness. The research direction is now the blind controller, which senses only its own state, what the environment exposes and the consequences of its orders: see `../blind-controller/` (and `../blind-controller/REAUDIT.md` for exactly what was wrong here). Nothing in this folder was changed or deleted; its numbers are not evidence for the blind architecture.
