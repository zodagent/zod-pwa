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

## Conditions that apply to any further work

1. The frozen network `ulp-baseline-2/` is the baseline to beat. `ulp-baseline-1/` is kept only as a record of a failure.
2. The hand-written rules are kept as a comparison baseline.
3. Real notes are used for testing and are not trained on.
4. The score is not changed to accommodate an observed failure without a ledger entry and a rerun (`SCORING-LEDGER.md`).
5. No second application until the first has a credible evaluation. No language-model work in this track.

## Files

- `ulp-baseline-2/`: the frozen corrected network, its report, the hashes of the code it was judged with, and two scripts that re-evaluate it
- `ulp-baseline-1/`: the first network, whose gate was vacuous (superseded)
- `EXPLOITS.md`: the three scoring exploits, what they share, and the sensitivity test
- `SCORING-LEDGER.md`: every consequence the score charges, with provenance and versions
