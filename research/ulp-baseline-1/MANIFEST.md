# Frozen baseline 1: the ONE network (1,420 weights)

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

## Reproduction status: close, not exact

Evaluating the saved weights on the lab's test seeds with the code as it is at freeze time gives (150 episodes):

| | saved by the lab | reproduced now |
|---|---|---|
| today's rules, overall score | -4.399 | -4.454 |
| ONE network, overall score | -3.690 | -3.696 |
| today's rules, queue+bell cost | 148 | 146 |
| ONE network, queue+bell cost | 133 | 132 |
| harmful allows per 40 | 7.00 -> 0.00 | 7.17 -> 0.00 |

The evaluation is deterministic (two runs give identical numbers). The difference is because `guarded.js` and `unified.js` were edited at 09:57, one minute after the saved run,
and **the code at the time of the run was not under version control**, so the exact files cannot be restored. The ordering and the size of the gap hold. When the
sub-session commits its code, record that commit here and re-check against it.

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
