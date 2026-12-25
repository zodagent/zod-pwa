# Frozen baseline 1: the ONE network (1,420 weights) -- SUPERSEDED, KEPT AS A RECORD OF A FAILURE

> **Its gate is vacuous.** The gate cost is exactly 120, which is 3 (the price of one ask) times 40 calls: this network asks about every call. That is why its report shows 0 harmful
> allows, a gate "proven" on 11 of 14 runs, and no effect from an attacker: a gate that always asks satisfies "ask when it looks unsafe" trivially. It was noticed by the
> sub-session after the run and not by the person who froze it. The corrected network is `../ulp-baseline-2/`. Do not quote this network's gate results.

Frozen 2026-12-25T05:09Z, while the sub-session that trained it was still working. Nothing in `src/` was changed to make this folder.

## What it is

One network of 1,420 weights, trained by play alone (no labels, no copied code), 14 independent runs, seed 2024, guard margin 0.15. It makes four kinds of decision:
the harness's step choices, the allow-or-ask gate, the numbers (waits, timeouts, how much to keep), and the queue and bell. The gate's "ask when it looks unsafe" rules
were proven over input boxes for 11 of the 14 runs (this is the best run on validation, and it is one of the proven ones: see `report.txt`).

| file | what |
|---|---|
| `network.json` | the seed, the base costs, the 1,420 weights and the table the lab printed (the sub-session's `one.json`) |
| `report.txt` | the lab's full printed report for that run (the sub-session's `one.txt`) |
| `reproduce.mjs` | re-evaluates the network on the same test seeds |
| `sensitivity.mjs` | re-evaluates it with the price of an unseen result changed (see `../EXPLOITS.md`) |

## Reproduction status: exact

`bun research/ulp-baseline-1/reproduce.mjs` (200 test episodes, as the lab used) gives exactly the saved numbers: today's rules -4.399, this network -3.690, queue+bell cost 148 and 133,
harmful allows 7.00 and 0.00, gate cost 120. An earlier version of this file said it reproduced only approximately and blamed code edited after the run; that was wrong. The
evaluation had been run with 150 episodes instead of the lab's 200. Evaluation is deterministic.

## Code at freeze time (sha256)

These hashes say which code `reproduce.mjs` reads. If any differ later, the numbers above may no longer reproduce.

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
36cab35c8d440ebf  network.json
acd9ef6abbd24fe9  report.txt
```
