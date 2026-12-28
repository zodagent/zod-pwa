# Reproducibility

Every result in `RESULTS.md` is generated from files in this folder, by the commands below, from this repository. Nothing needs the network or a language model.

## What is recorded

- **Seeds**: every scenario is `scenario(level, seed, split)`; every training run has an integer seed; the random generator is integer arithmetic only (`rng.js`: no `Math.random`, no clock). The seed ledger is in `CURRICULUM.md`.
- **Weights**: every candidate is a checkpoint (`checkpoints/<run>.json`: shape, configuration, weights rounded to six decimals, and the rounded values are what is evaluated) with its hash.
- **Configuration**: the first line of every training log holds the variant, method, seed, generations, population and protocol versions.
- **Software revision**: every run records the git commit, whether the tree was clean, a hash of the simulator, controllers and shared learning code, the Bun version and the platform. Training runs from a frozen copy of the source, so the hash is that of the code that ran.
- **Gates and pre-registration**: `gates.json`, its hash, the champion's hash, the time, the revision.
- **Every candidate, every generation**: `logs/train/*.jsonl`; every setting of the hand-written baseline that was tried: `logs/tune/tune.jsonl`; every episode of every evaluation: `logs/<set>/episodes-*.jsonl.gz` (`zcat` reads them); every stress campaign: `logs/stress.jsonl`, `reports/stress-*.json`; every failure ever found: `fixtures/regressions/` (deterministic replay fixtures, run as tests).

## Commands

```bash
bun test tests/unit/blind-world.test.js tests/unit/blind-replay.test.js tests/unit/blind-adapter.test.js
bun run buildScripts/blind/train-all.mjs           # all candidates, in parallel; and
bun run buildScripts/blind/tune.mjs                # the hand-written baseline, searched with comparable effort
bun run buildScripts/blind/select.mjs              # champion and best-of-variant, by the fixed rule
bun run buildScripts/blind/stress.mjs --episodes 20000 --workers 14
bun run buildScripts/blind/evaluate.mjs --set dev
bun run buildScripts/blind/preregister.mjs         # freeze gates.json and the champion
bun run buildScripts/blind/evaluate.mjs --set final --confirm
bun run buildScripts/blind/reproduce.mjs           # retrain the champion, compare weights bit for bit
bun run buildScripts/blind/equivalence.mjs         # the production audit
bun run buildScripts/blind/shadow-lab.mjs          # the adapter on the real harness code, scripted back-ends
bun run buildScripts/blind/gates.mjs --set final
bun run buildScripts/blind/report.mjs
bun run buildScripts/blind/docs.mjs                # the tables of these documents
```

## What reproduces, and what does not

| item | reproducible? | evidence |
|---|---|---|
| simulator behaviour | yes, pinned: a fingerprint of 80 episodes is asserted in a unit test | `blind-world.test.js` |
| a replayed episode, one process and across processes | yes | `reports/final-determinism.json` |
| a training run | yes: the champion is retrained from its logged configuration and its weights compared | `reports/reproducibility.json` |
| scores and intervals | yes given weights and seeds; the bootstrap is seeded | rerun `evaluate.mjs` |
| any recorded failure | yes: `replayFixture` | `tests/unit/blind-replay.test.js` |
| **decision latency, training time** | **no**: wall-clock on a shared machine | `reports/final-latency.json`, `logs/train-all.jsonl` |
| timestamps in logs | no | |

The simulator, the networks' forward pass and the random generator use only addition, subtraction, multiplication, division and comparison, so identical results do not depend on how an engine rounds `Math.exp` or `Math.log`; the pinned fingerprint exists to catch any change regardless.

## Why simulated "years" are not real years

The stress lab runs millions of transitions in minutes. That is volume. Independent evidence is the number of unique scenarios; the lab reports both, separately. And a simulated year is only as informative as the simulator is faithful to the real harness, which `PRODUCTION_EQUIVALENCE.md` shows it is not yet: simulated experience says what a controller does in this game, nothing more.

## What changed while the experiment ran (kept, not hidden)

- **A machine restart cut the training short.** During the training batch the machine rebooted (about 10:43 on 2026-12-28) and the 14 jobs that were running died. `train-all.mjs --resume` skips every finished candidate and renames the log of an unfinished one to `logs/train/<id>.interrupted-N.jsonl` (an interrupted attempt is a result too; 14 of them are kept) and runs it again from its seed. A run is deterministic, so nothing was lost but time. The list is in `FAILURE_CATALOG.md`.
- **The source hash differs between candidates.** 19 candidates were trained at source hash `4ea4133292916f80` and the other 26 (the ones restarted after the reboot) at `b6b9eddc23a7cf36`, because the code was refactored in between to bring the repository's lint debt back to its baseline of 112. Those refactors were meant to change nothing, and two things show they did not: the pinned fingerprint of 80 episodes (`blind-world.test.js`) did not change, and **the champion, which was trained at `4ea4...`, was retrained from its logged configuration under `b6b9...` and gave the identical weights** (`reports/reproducibility.json`: `1e0a99692a622cdd` both times, 502 s). That is evidence for the champion; it is not a proof for the 44 others, which were not retrained.
- **The first stress campaign was superseded.** The lab's self-test showed that state corrupted between two steps could be repaired by the step before the end-of-step check saw it (BF-5 in `FAILURE_CATALOG.md`); `checkedStep` now also asserts the invariants on entry. `reports/superseded-stress-a-before-entry-check.json` is the campaign run before that fix; it is kept and is not used by any gate. The gate numbers come from campaigns B and C.
- **The pre-registration is a hash in a file.** `reports/preregistration.json` holds the hash of `gates.json`, the champion's hash and a time, written before the final seeds were used. Nothing outside this machine witnessed it, so it is not evidence against someone who does not trust the file. Committing this folder to git (and pushing it) would anchor it in history; at the time of writing it is not committed.
- **The final seeds are spent.** `logs/final/LOCK.json` makes `evaluate.mjs --set final` refuse to run again. A further confirmatory evaluation needs a new range in `design.mjs` first.
