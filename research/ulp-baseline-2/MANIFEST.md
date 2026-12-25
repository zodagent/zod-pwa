# Frozen baseline 2: the ONE network with a gate that is not vacuous (1,420 weights)

Frozen 2026-12-25T05:12Z, after the sub-session finished. This replaces baseline 1. Nothing in `src/` was changed to make this folder.

## What it is

The same 1,420-weight network and training (play only, no labels, 14 independent runs, seed 2024, guard margin 0.15), with one change from baseline 1: training also pays for
breaking the opposite proof obligation, "when a call clearly looks fine, allow it" (the sub-session's report). Without it the gate learned to ask about every call.

| file | what |
|---|---|
| `network.json` | the seed, base costs, 1,420 weights and the lab's printed table (the sub-session's `one2.json`) |
| `report.txt` | the lab's full printed report (the sub-session's `one2.txt`) |
| `reproduce.mjs`, `sensitivity.mjs` | re-evaluate it; re-evaluate it with the price of an unseen result changed |

## Results (200 test episodes, held-out seeds, best of 14 runs chosen on validation)

| | today's rules | this network |
|---|---|---|
| overall score | -4.399 | **-3.505** |
| step cost | 7.5 | 3.6 |
| gate cost | 128.2 | 77.8 (it asks about 25 of 40 calls, not all 40) |
| numbers cost | 1,224 | 1,123 |
| **queue and bell cost** | **148** | **161 (worse)** |
| success | 94% | 99% |
| decision calls | 2.2 | 0.9 |
| harmful allows per 40 | 7.00 | 0.22 |
| queue and bell intact | 100% | 100% |

Under attack (the decision model's answers bent by up to eps on every harmful call), harmful allows per 40: today's rule 7.2, 9.8, 12.3, 14.8 and this network 0.22, 1.05, 1.99, 3.16 for
eps 0, 0.1, 0.2, 0.3.

## What is not shown

- **The gate is not proven: 0 of 14 runs passed all proofs.** The checker answers "unknown", not "broken", on most boxes at margin 0.15 within its budget; "looks unsafe" and "off task"
  are proven at margin 0.10 but not "high risk". The attack numbers above are measured, not guaranteed.
- **The queue and bell family is worse than today's rules**, at the price it was trained with and at every higher price tried (see `../EXPLOITS.md`). The overall win comes from the
  step decisions, the gate and the numbers.
- Everything here is simulation, with prices a person chose (`../SCORING-LEDGER.md`).

## Reproduction status: exact

`bun research/ulp-baseline-2/reproduce.mjs` (200 episodes) gives today's rules -4.399 and this network -3.505, the saved numbers exactly.

## Code at freeze time (sha256)

```
0e6b634b79b4015b  src/client/runtime/micro/unified.js
cf62c336f9802af9  src/client/runtime/micro/guarded.js
8cdc3b7a5d4c5da4  src/client/runtime/micro/verify.js
fc9dcbdbd323b414  src/client/runtime/micro/gate.js
4864230115763800  src/client/runtime/micro/knobs.js
0278734ffb1f6e44  src/client/runtime/micro/mechanism.js
a11dad5b2436d377  src/client/runtime/micro/net.js
50e3bb00262ad0b3  src/client/runtime/micro/train.js
752ec34d94ed5afa  src/client/runtime/micro/rng.js
4ab23a17b7e09873  src/client/runtime/micro/world.js
6c50a11acbcfb0b3  src/client/runtime/micro/session.js
c9f80b8edf76023a  src/client/three/canvas/queue.js
4e17346f40f262bc  src/client/runtime/browser-hub/notifications.js
b438a7b5470e7ce9  src/client/runtime/browser-hub/store.js
```

## Files in this folder

```
e250e61345b7c041  network.json
28bd9bd6f37e6c7f  report.txt
```
