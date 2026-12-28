# The blind 1K harness controller

> **This work now has its own repository: [`zodagent/zod-blind-controller`](https://github.com/zodagent/zod-blind-controller)** (the model, the simulator and lab, all the evidence, a model card, and the *model pack* that the PWA and the daemon download). This folder is the copy it was developed in; the repository is the one that is kept up to date.

A tiny learned controller (about 1,000 weights) that operates a simulated AI harness the way a bat navigates: it senses its own state, what the environment exposes and the measurable consequences of its orders; it never senses another intelligence's reasoning, a classification of its work by a model, a teacher's label or a hidden simulator field. It is trained from random weights by interaction alone (evolution; no imitation, no hand-written teacher), and judged against hand-written competitors that see exactly what it sees.

**No real language model is used anywhere.** The large model, the fast model, the helper agents and the person are tables of probabilities, prices and delays; JEV is not part of the world at all.

This replaces the research direction of `research/strategic-controller/` (v1, "assisted"), which is kept untouched as history: `REAUDIT.md` says exactly where v1 gave its controller information it would not have, and none of v1's numbers is evidence here.

## Read in this order

| file | what it is |
|---|---|
| [EXPERIMENT_NOTES.md](EXPERIMENT_NOTES.md) | the final report: the fifteen questions answered, measured vs hypothesis vs unknown, and where each gate stands |
| [RESULTS.md](RESULTS.md) | every number, generated from the reports, each table naming its source |
| [PROMOTION_GATES.md](PROMOTION_GATES.md) | the ten pre-registered gates and the verdict |
| [FAILURE_CATALOG.md](FAILURE_CATALOG.md) | every failure found, replayable, and what the stress lab did and did not exercise |
| [REAUDIT.md](REAUDIT.md) | what was wrong with v1, and how each of its components was classified |
| [BLIND_ARCHITECTURE.md](BLIND_ARCHITECTURE.md) | the idea, the three worlds, what is deliberately absent |
| [SENSORY_PROTOCOL.md](SENSORY_PROTOCOL.md), [ACTION_PROTOCOL.md](ACTION_PROTOCOL.md) | the two protocols, versioned |
| [ENVIRONMENT_MODEL.md](ENVIRONMENT_MODEL.md), [CURRICULUM.md](CURRICULUM.md) | the physics (assumptions, listed) and the ten levels |
| [TRAINING_METHODS.md](TRAINING_METHODS.md), [ADVERSARIAL_TESTS.md](ADVERSARIAL_TESTS.md) | how it is trained and how it is attacked |
| [ENGINEERING_CONTRACT.md](ENGINEERING_CONTRACT.md) | TigerStyle applied: invariants, postconditions, bounds, determinism |
| [PRODUCTION_EQUIVALENCE.md](PRODUCTION_EQUIVALENCE.md) | the audit against the real Zod harness (gates 8-10) |
| [REPRODUCIBILITY.md](REPRODUCIBILITY.md) | how to rerun everything, and what does not reproduce |

## Evidence

| folder | what is in it |
|---|---|
| `logs/train/` | one JSONL per training run: every generation and the candidate |
| `logs/tune/tune.jsonl` | every setting of the hand-written baseline that was tried |
| `logs/final/`, `logs/dev/` | per-episode results (`episodes-*.jsonl.gz`: `zcat` reads them); `final/LOCK.json` is the lock on the confirmatory evaluation |
| `logs/stress.jsonl`, `reports/stress-*.json` | the long-running lab |
| `logs/shadow/` | the adapter on the real harness code |
| `checkpoints/` | every candidate (weights, shape, configuration, validation score, hash); `selected.json`, `reference.json` |
| `fixtures/regressions/` | deterministic replay fixtures of every failure the stress lab kept |
| `reports/` | the aggregates behind every table |
| `gates.json` | the pre-registered thresholds |

## Code

`src/client/runtime/micro/blind/`: `protocol.js` (the senses and the orders), `world.js` + `machines.js` (the physics), `levels.js`, `faults.js`, `contract.js`, `controller.js`, `policies.js` (hand-written competitors), `variants.js` (conditions and attacks), `adapter.js` (the real-harness window). `buildScripts/blind/`: the lab. Tests: `tests/unit/blind-*.test.js`.
