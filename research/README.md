# Research record: one small learned policy for Zod's judgement

The question, stated as narrowly as the evidence allows:

> Can one small learned policy replace several independently hand-written decision rules, through a common state-and-action interface, and keep doing so on situations and applications it was not trained on?

## Where it stands

| | |
|---|---|
| A. Decision replacement | **demonstrated in simulation**: one 1,420-weight network beat today's rules and a hand-written rule set on four decision families, with the queue and bell code intact |
| B. Decision generalization | **not demonstrated**: only noisier, slower and longer variants of the same worlds were tried; no unseen task types, no real notes |
| C. Interface generalization | **not demonstrated**: no second application |

## Conditions that apply to any further work

1. The frozen network (`ulp-baseline-1/`) is kept and is the baseline to beat.
2. The hand-written rules are kept as a comparison baseline.
3. Real notes are used for testing and are not trained on.
4. The score is not changed to accommodate an observed failure without a ledger entry and a rerun (`SCORING-LEDGER.md`).
5. No second application until the first has a credible evaluation. No language-model work in this track.

## Files

- `ulp-baseline-1/`: the frozen network, its report, the hashes of the code it was judged with, and two scripts that re-evaluate it
- `EXPLOITS.md`: the three scoring exploits, what they share, and the sensitivity test
- `SCORING-LEDGER.md`: every consequence the score charges, with provenance and versions
