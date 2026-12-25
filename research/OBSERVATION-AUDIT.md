# Observation audit: what the network is given, and where it comes from

> **Mapping version 2 is built** (see the last section). The tables below describe **version 1**, the mapping every note made so far was recorded with; the version 2 section says what changed.

The ONE network was trained on simulated vitals. In the app it is run (as a shadow) on the same twelve slots, but MAPPED from what the harness records (`browser-hub/policy-state.js`). A network can only
judge by what it is shown, so this is the first thing to get right. This audit covers the twelve **step** slots. The gate's six inputs and the queue and bell's twenty are not audited yet.

How it was measured: `bun run micro:coverage` plays five scripted scenarios through Zod's own harness code (a whole hub in memory, a mock decision model and a mock chat model): an immediate answer,
three good steps, a failing tool again and again, good-failing-good, and a ten-step run. That gave **24 real cycles**, compared with 3,998 simulated states (today's rule playing the lab's world).
The sample is small and scripted: it shows what the real harness can and cannot produce, not what real use looks like. Output: `observation-coverage.txt`.

## The twelve slots (mapping version 1)

| slot | where it comes from in the real harness | class | in the real harness |
|---|---|---|---|
| progress | steps taken so far, saturating (the simulator knows how far the objective is) | proxy | comparable range |
| errStreak | failed tool results in a row, from the history | derived | comparable |
| repeats | the same result again and again | derived | comparable |
| changed | the last result differs from the one before | derived | a different range (real 0.50, simulated 0.80) |
| delta | the last step worked, as 0.6 | proxy | barely moves (two levels) |
| latency | how long the last *decision* took | proxy | reads 0 in this test only because the mock models answer instantly |
| limited | not recorded | **absent** | never moves |
| toolErr | the last tool result failed | direct | comparable |
| callsUsed | decisions made over the run budget | derived | comparable |
| stepsUsed | cycle number over the step limit | direct | comparable |
| idle | the same as repeats here | proxy | comparable |
| evidence | not available | **absent** | never moves |

`policy-host.test.js` keeps this table honest: every slot must have a source entry, and the two "absent" slots must be exactly zero over 200 random runs.

## What this shows

1. **Two slots are structurally empty:** `limited` and `evidence`. The network was trained with both present, so on real states it is running with two of its inputs held at zero.
2. **`limited` is a plumbing gap, not a missing fact.** `requester.js` sees the provider's 429 and 503 and waits them out, then forgets. Recording it for the harness is the cheapest fix.
3. **`latency` has a better source than the one used.** Provider request times are already kept (`st.times`, kind `model`); the mapping uses the decision model's time instead.
4. **Four slots are proxies** with a different meaning from the simulator's (progress, delta, latency, idle). They move, but they do not mean the same thing.

## The completion-evidence problem

The simulator tells the network when the objective is met (`evidence` = 1 in about 85% of finished states), and the network chooses `finish` only then. The real harness has nothing like it. Candidates, with where each comes from:

| candidate signal | provenance | independent of the decision model? | covers |
|---|---|---|---|
| the decision model's own "is it done" answer (`done`, `unverified_done`) | external model | **no**: it is the judgement the network is meant to help replace | every cycle, already paid for |
| a plan's unmet checks (`parts.js unmet`) | judged by the decision model | **no** | planned runs only |
| the share of a plan's parts that have finished | the harness's own part states | yes, deterministic | planned runs only; "finished" means the part's own loop ended, not that its goal was met |
| the last tool result succeeded and nothing is outstanding | the harness | yes | every cycle, but weak: it says nothing about the objective |
| an artifact the request named exists | the harness | yes | only where the request names one: needs reading the request |

Recommendation (not done): replace the single `evidence` slot with **two**, `planProgress` (deterministic, planned runs only) and `modelDone` (external, marked as such), plus a **known** mask so a missing
value is not read as zero. Do not feed the decision model's answer in as `evidence = true`: that makes the network echo the thing it is supposed to replace. Doing this changes the mapping (version 2) and
means retraining; version 1 stays frozen so the existing shadow notes remain comparable.

## Not done here

- The gate's inputs (they are the decision model's answers) and the queue and bell's inputs.
- A mapping version 2. Every shadow note records `map: 1`, so notes made under a better mapping will never be mixed with these.
- Measurement on real use: only 24 scripted real-harness cycles, and one real browser note.

## Mapping version 2 (built)

What changed, and how each change was checked:

| slot | version 1 | version 2 | checked by |
|---|---|---|---|
| limited | always 0 | the provider's 429 and 503 waits in the last minute, counted by the requester (`st.limits`), as count/2 | a real hub run where the chat model answers 429 once: the next note has `lim: 1` and the slot at 0.5 (`policy-signals.test.js`) |
| latency | how long the last *decision* took | the provider's last model request (`st.times`, kind `model`), over 5 s | unit tests: a slow decision does not move it, a slow model request does |
| progress | steps taken, saturating | in a planned run, the share of the plan's parts finished (counted by the harness); otherwise as before | a real hub run with a plan |
| evidence | always 0 | 1 when a plan's parts have all finished; 0 otherwise | a real hub run with a plan: the note after the plan has `pk: 1, pd: 1` and the slot at 1 |

Beside the vitals, every note now also keeps `pk` (a plan has run), `pd` (its share), `lim` (slow-downs in the last minute), `lat` (the provider's last request time in ms), and the decision model's own estimate that the objective is met: `md`, with `mdk` saying whether it is known (a missing number is not zero).
**The decision model's estimate is never given to the network**, only recorded: feeding it in as evidence would make the network echo the judgement it is meant to help replace. A test checks that changing it changes nothing in the vitals.

`decide.js` now hands back that estimate (`pDone`) with each decision; nothing in any decision changed.

Coverage with the new scenarios (33 real cycles, `observation-coverage.txt`):

- `limited` moves in 2 of 33 real rows (the one scenario that has a 429), `latency` in 2 of 33 (the mock models answer in about a millisecond), `evidence` in 1 of 33 (the cycle after a plan finishes).
- So all three are now **real signals, but rarely on**. That is what real use looks like for them (a provider is not usually slow; most runs have no plan), but it also means the network will see them seldom.

Checked in a real Chrome (the real hub worker with real browser storage and a mock model whose provider answers 429 once): the first step's note had no slow-down, and the note after the provider's 429 had `lim: 1`, the provider's request time at 1,247 ms,
`limited` at 0.5 and `map: 2`. The network's choice moved with it, from `defer` to `wait`, which is what it learned to do for a slow provider in the simulator. Both notes recomputed offline from only the recorded numbers to the identical choice and margin.
This shows the signal gets through and the notes replay; it does not show that the network's choices are good.

Still not solved:

1. **`evidence` of 0 means "not known", not "not done".** The network cannot tell the two apart, and it was trained in a world where 0 meant "not done". It cannot use a "known" flag until it is retrained with one (the network's input layout is fixed at 12 slots). This is why `mdk` and `pk` are recorded: they are the training signal for a retrained version.
2. **Outside planned runs there is still no completion evidence.** Most runs are not planned. For them `evidence` stays 0.
3. **The network was not retrained.** Its weights were trained on the simulator's meanings. Version 2 makes the real inputs closer to those meanings; it does not make them equal. Whether the shadow agrees with the decision model more or less than before is not known; there are too few real notes to say.
4. **Notes under the two mappings are different experiments.** Every note records `map`, and the shadow report counts them apart.
