# Research record: one small learned policy for Zod's judgement

The question, stated as narrowly as the evidence allows:

> Can one small learned policy replace several independently hand-written decision rules, through a common state-and-action interface, and keep doing so on situations and applications it was not trained on?

## Where it stands

| | |
|---|---|
| A. Decision replacement | **partly demonstrated, in simulation.** One 1,420-weight network (baseline 2) beat today's rules overall (-3.505 against -4.399) on the step decisions, the allow-or-ask gate and the numbers. It is **worse** than today's rules on the queue and bell (161 against 148). Its gate is much safer than the hand rule under attack (3.2 against 14.8 harmful allows per 40 at the strongest attack) but is **not proven**: 0 of 14 runs passed all proofs |
| B. Decision generalization | **not demonstrated**: only noisier, slower and longer variants of the same worlds were tried; no unseen task types, no real notes |
| C. Interface generalization | **not demonstrated**: no second application |

## A correction (read this)

The first frozen network (`ulp-baseline-1/`) was reported as having a gate that was proven, never allowed anything harmful and was unaffected by attack. That gate was **vacuous**: it asked about
every call (its gate cost is exactly 40 asks at 3 each). A proof that "it asks when a call looks unsafe" is satisfied by a gate that always asks. The sub-session found this and retrained with
the opposite proof ("allow when a call clearly looks fine"). Baseline 2 is the baseline to beat. Baseline 1 is kept as a record of how a result can look excellent and mean nothing.

## What is built in the app (policy host)

`src/client/runtime/browser-hub/policy-host.js` is one entry, `decide(kind, state)`, with a manifest (`KINDS`) of what each judgement point reads and may answer.

| kind | in charge | learned network |
|---|---|---|
| `stuck` (the same step four times ends the loop) | the old rule, unchanged | none |
| `planReuse` (reuse a saved plan at 80% or more) | the old rule, unchanged | none |
| `step` (what the agent loop does next) | the decision model, as before | **shadow only**: its choice is written beside what the decision model decided |
| queue and bell, gate, numbers, permissions | untouched | not connected (the network lost on the queue and bell; the gate is unproven) |

The network's weights ship as 2.3 KB (`micro/unified-pack.js`, 8-bit, agreeing with the full network on 99.8% of simulator states). Each cycle note carries the twelve numbers the network saw,
its choice, its margin and a version number, so a note replays exactly (`bun run micro:shadow -- notes.json`). Checked in a real browser: a chat through the hub worker produced a note that
recomputed offline to the identical choice, margin and version. The notes are numbers only and stop with the Decision notes switch.

## Slot manifest gaps (what the network is given in the simulator that the real harness cannot give it)

The shadow (`browser-hub/policy-host.js`) runs the network on twelve step vitals that `policy-state.js` MAPS from what the harness records. Some have no real source:

| vital | in the simulator | in the real harness |
|---|---|---|
| evidence | 1 when the result proves the objective is met | **none**: only the decision model judges "is it done", and that is the call a gate was meant to avoid. The network only chooses `finish` when this is present, so in the shadow it never does |
| progress | how far along the objective is | a guess from the number of steps taken so far |
| limited | the provider's "slow down" (429) | not visible |
| latency, calls, steps, repeats, errors | real quantities | mapped from the history and the decision log; approximate |

So the shadow can say little about "skip the question because the run is finished" until a real evidence signal exists. It can still show how the network behaves on the other vitals, and every note keeps the raw numbers so a better mapping can be replayed over old notes.

## Conditions that apply to any further work

1. The frozen network `ulp-baseline-2/` is the baseline to beat. `ulp-baseline-1/` is kept only as a record of a failure.
2. The hand-written rules are kept as a comparison baseline.
3. Real notes are used for testing and are not trained on.
4. The score is not changed to accommodate an observed failure without a ledger entry and a rerun (`SCORING-LEDGER.md`).
5. No second application until the first has a credible evaluation. No language-model work in this track.

## Files

- `ulp-baseline-2/`: the frozen corrected network, its report, the hashes of the code it was judged with, and two scripts that re-evaluate it
- `ulp-baseline-1/`: the first network, whose gate was vacuous (superseded)
- `PROGRAMME.md`: the research programme, the eight experiments and where each stands
- `OBSERVATION-AUDIT.md`: what the network is given in the app and where each input comes from (with `observation-coverage.txt`)
- `QUEUE-BELL-AUDIT.md`: why the corrected network is worse than today's rules on the queue and bell (with each baseline's `mechanism-breakdown.txt`)
- `EXPLOITS.md`: the three scoring exploits, what they share, and the sensitivity test
- `REUSE.md`: the reuse decision (reuse an earlier tool result, run again, or ask), tested on held-out task families: a failed first test, a repair, and what is still unshown
- `SCORING-LEDGER.md`: every consequence the score charges, with provenance and versions
