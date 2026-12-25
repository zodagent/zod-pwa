# Observation audit: what the network is given, and where it comes from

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
