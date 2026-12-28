# Reproducibility

Every result in `RESULTS.md` is generated from files in this folder, by the commands below, from this repository. Nothing needs the network or a language model.

## What is recorded

- **Seeds.** Every scenario is `scenario(level, seed, split)`; every training run has an integer seed; the evolution and gradient code use a seeded generator that depends only on integer arithmetic (`rng.js`: no `Math.random`, no clock). The seed ledger is in `EXPERIMENT_DESIGN.md`.
- **Weights.** Every candidate is a checkpoint (`checkpoints/<run>.json`) with its shape, its weights (rounded to six decimals, and the rounded values are what is evaluated) and the SHA-256 of them.
- **Configuration.** Every run's first log line holds its architecture, method, seed, generations, population, episodes per candidate and the protocol versions (observation, action, reward).
- **Software revision.** Every log line that starts a run holds `revision`: the git commit, whether the working tree was dirty, a hash of every source file the simulator and controllers are made of (`sourceHash`), the Bun version and the platform. Training runs from a frozen copy of the source, so the hash is that of the code that actually ran.
- **Gates and pre-registration.** `gates.json`, its hash, the champion's weight hash, the time and the revision, in `reports/preregistration.json`.

## Commands

```bash
bun run buildScripts/strategy/train-all.mjs        # tune the baseline, train every candidate (parallel; about 30-60 minutes on 16 cores)
bun run buildScripts/strategy/select.mjs           # choose the champion by the fixed rule
bun run buildScripts/strategy/evaluate.mjs --set dev
bun run buildScripts/strategy/preregister.mjs      # freeze gates.json and the champion
bun run buildScripts/strategy/evaluate.mjs --set final --confirm
bun run buildScripts/strategy/reproduce.mjs        # retrain the champion, compare weights bit for bit
bun run buildScripts/strategy/gates.mjs --set final
bun run buildScripts/strategy/shadow-lab.mjs       # the adapter on the real harness code, scripted model back-ends
bun run buildScripts/strategy/report.mjs           # RESULTS.md from the reports
```

## What reproduces, and what does not

| item | reproducible? | evidence |
|---|---|---|
| simulator behaviour | yes, pinned: a fingerprint of 128 episodes is asserted in a unit test; a change to the simulator changes it | `strategy-contract.test.js` |
| a replayed episode | yes: identical orders and rewards, same process and across processes | `reports/final-determinism.json` |
| a training run | yes: the champion is retrained from its logged configuration and its weights compared | `reports/reproducibility.json` |
| scores and intervals | yes given the weights and seeds; the bootstrap interval is seeded | rerun `evaluate.mjs` |
| **decision latency** | **no**: it is wall-clock time on the machine that ran it, reported with that caveat | `reports/final-latency.json` |
| **training time** | **no**: wall-clock, and depends on how many runs shared the machine | `logs/train-all.jsonl` |
| timestamps in logs | no (they are the time of writing) | |

A dependency this experiment does have: floating-point arithmetic. JavaScript uses IEEE doubles, so results are identical across machines with the same engine. The simulator, the controllers' forward pass and the random generator use only addition, subtraction, multiplication, division and comparison (the generator builds its own logarithm, `rng.js`), so they do not depend on how an engine rounds `Math.exp` or `Math.log`; `Math.exp` appears only in the sampling used by policy-gradient *training*. The pinned fingerprint exists to catch any change regardless.

## Source revisions in this experiment

The source hash (`revision.sourceHash`: every file under `src/client/runtime/micro`) changed three times. Behaviour did not, and that is checked, not assumed.

| when | hash | what it is |
|---|---|---|
| training (all 45 runs, from a frozen copy) | `05d5f2f49b1b5908` | the simulator after the three fixes, the competitors, the perturbation hooks (off by default) |
| pre-registration and the final evaluation | `c04c4dd4b1de6808` | the same, after refactors that split large functions (`advance`, `snapshot`, the competitors, `harnessView`), moved `measures` into its own file, and added the shadow adapter |
| after the final evaluation | `83bc4558b3d00046` | one import re-ordered by the formatter in `run.js` |

What ties them together: the pinned fingerprint of 128 episodes (`strategy-contract.test.js`) passes at every hash, and **retraining the champion from its logged configuration with the current sources reproduces its weights bit for bit** (`reports/reproducibility.json`, run after the refactors). The git commit recorded in the logs is `0a443f8` with the working tree dirty: nothing of this experiment is committed yet, so the commit is not a timestamp (committing it would make it one).

## Check a headline number without trusting my code

The per-episode logs are plain JSONL (gzip-compressed). This recomputes the headline of `RESULTS.md` (champion minus reference, levels 4 to 7, paired by scenario) from `logs/final/episodes-nominal.jsonl.gz` alone, with nothing from `buildScripts/`:

```python
import gzip, json, math, collections
by = collections.defaultdict(dict)
for line in gzip.open('logs/final/episodes-nominal.jsonl.gz', 'rt'):
    e = json.loads(line)   # keys: c controller, l level, s scenario seed, v condition, score, ...
    if e['l'] in (4, 5, 6, 7) and e['c'] in ('learned-1K', 'tuned-heuristic'):
        by[(e['l'], e['s'])][e['c']] = e['score']
d = [v['learned-1K'] - v['tuned-heuristic'] for v in by.values()]
m = sum(d) / len(d); sd = math.sqrt(sum((x - m) ** 2 for x in d) / (len(d) - 1))
print(len(d), round(m, 3), '+-', round(1.96 * sd / math.sqrt(len(d)), 3))   # 2000 1.404 +- 0.613
```

Any scenario can be replayed: `scenario(level, seed, 'test')` (plus the variant named in `v`, from `variants.js`) and the checkpoint named in `checkpoints/selected.json`.
