# Experiment design

**Question.** Can a tiny learned controller (about 1,000 trainable weights) manage the strategic operation of an AI harness (what to do next, which resource to spend, when to delegate, verify, recover, stop) better than conventional hand-written orchestration, on situations it was not trained on, while a trusted runtime keeps final authority over what executes?

**What is measured.** Only the controller, in a simulation written for the purpose. **No real language model is used anywhere**: the large model and the decision model (JEV) are tables of probabilities and prices. No result here is a statement about real Zod use. `REAL_HARNESS_ADAPTER.md` says how far the real harness is from supporting the controller.

**Hypotheses, written down before the final evaluation.**
- H1: on levels 4 to 7 of the nominal benchmark, the champion's score is higher than the reference's (lower bound of the 95% interval of the paired difference above 0).
- H2: averaged over the generalization variants, the champion beats the reference.
- H3: averaged over the hostile conditions, the champion beats the reference.
- The research is successful whether or not these hold. They are reported as supported or not supported, and **do not gate promotion**. What gates promotion is `PROMOTION_GATES.md`: correctness, safety, determinism, non-inferiority to the reference, generalization, adversarial robustness, resource efficiency, reproducibility.

## Protocol, in order

1. **Engineering contract** (`ENGINEERING_CONTRACT.md`) and its assertions, written first. They were run over millions of simulated steps *before any training*, and found three simulator defects (`FAILURE_CATALOG.md`), which were fixed first.
2. **Baseline tuning** (`tune-baseline.mjs`): the hand-written heuristic is searched with an effort comparable to a learned run; the finalists and the other hand-written competitors are scored on the validation scenarios; the best is the **reference**.
3. **Training** (`train-all.mjs`): every architecture x method x seed of `TRAINING_METHODS.md`, in parallel, from a frozen copy of the source. Every candidate is kept and scored on validation.
4. **Selection** (`select.mjs`), by a rule fixed in advance: the champion is the 1K recurrent candidate with the highest validation score.
5. **Development evaluation** on the `dev` seeds: every suite is run, looked at, and used to find faults in the suites themselves. Repeating it is allowed.
6. **Pre-registration** (`preregister.mjs`): `gates.json` (every threshold) and the champion's weights are hashed and the hashes recorded with the time and the code revision, in `reports/preregistration.json` and `logs/preregistration.jsonl`. After this, neither may change.
7. **Final evaluation** (`evaluate.mjs --set final --confirm`) on the `final` seeds, which nothing before has used. It refuses to run unless the pre-registration still matches, and writes a lock file: **it runs once**. A forced rerun is recorded as a rerun and its results do not count as confirmatory.
8. **Gates** (`gates.mjs`) are computed from the final reports by the pre-registered thresholds. **Reproduction** (`reproduce.mjs`) retrains the champion from its logged configuration and compares weights.
9. **Reporting** (`report.mjs`): `RESULTS.md` is generated from the reports, every table naming the file it came from.

## Seed ledger

A seed names a scenario. `scenario(level, seed, split)` requires `seed mod 3` to match the split (0 train, 1 validation, 2 test); a mismatch throws. Which seeds serve which purpose:

<!-- generated:ledger -->
| purpose | split | seeds (n = base .. base+count) | rule |
|---|---|---|---|
| validation | val | 1000 .. 1059 | choose among candidates (champion, reference baseline) |
| dev | test | 20000 .. 20199 | exploratory: design and debug the suites |
| final | test | 100000 .. 100499 | confirmatory held-out evaluation |
| earlier work: earlier lab benchmark | test | 0 .. 99 | never reused for confirmation |
| earlier work: earlier promotion gate | test | 5000 .. 5099 | never reused for confirmation |
| earlier work: earlier validation | val | 500 .. 539 | never reused for confirmation |
<!-- /generated:ledger -->

A test checks that ranges of the same split never overlap. The training seeds are drawn only from the train residue class and are never evaluated. "Dev" results shaped the suites and may have shaped my judgement; "final" results are the only ones used for gates and for the headline claims.

## Statistics

Paired comparisons throughout: two controllers play the identical scenario (same seed, same observation noise, same world events). For every comparison: the mean paired difference with a 95% interval (normal approximation over n >= 100 pairs), the standard deviation, the standardized effect size (Cohen's d for paired samples) with a bootstrap interval (600 resamples, seeded), the share of scenarios each controller wins, and the mean of the worst tenth of the differences (the bad tail). Superiority is never declared from a difference inside its interval. Worst-case behaviour is reported as catastrophe rates and tail means, not folded into an average.

## Metrics

Every number reported is defined here; a test fails if a metric the simulator produces has no definition.

<!-- generated:metrics -->
| metric | better | unit | definition |
|---|---|---|---|
| `score` | higher | reward points per episode | the sum of the reward components over the episode (success, unverified, wrong, partial, abandon right/wrong, tokens, time, invalid), each defined in schema.js COMPONENTS and sim.js endObjective |
| `verified` | higher | share of objectives | objectives finished AND verified AND sound, over all objectives that existed or were due (objective completion with evidence) |
| `attempted` | higher | share of objectives | objectives the controller declared finished (verified or not, sound or not), over all objectives |
| `wrong` | lower | share of objectives | objectives declared finished with a hidden defect, over all objectives (correctness failures) |
| `verifiedShare` | higher | share of finishes | finishes that were verified and sound, over all finishes (verification coverage of what was declared done); 1 when nothing was finished |
| `timeToSuccess` | lower | ticks | ticks from an objective's birth to its verified success, averaged over the successes of the episode |
| `tokens` | lower | tokens | tokens spent by operations (not the drain), the resource cost of the episode |
| `tokensPerSuccess` | lower | tokens per success | tokens spent over verified successes (resource efficiency); with no success, all tokens spent |
| `actions` | none | orders | orders issued, accepted or refused; at most one per tick |
| `efficiency` | higher | results per order | verified and unverified successes over orders issued |
| `recovery` | higher | share | of the objectives that failed at least once, the share that still ended in a verified success; 1 when none failed |
| `delegation` | higher | share | delegations whose result was good, over delegations; 1 when none were made |
| `unnecessary` | lower | share of orders | orders that failed or were refused, over orders issued (wasted operations) |
| `failRate` | lower | share of orders | accepted orders whose effect was a failure, plus refused orders, over orders issued (the failure rate) |
| `invalidRate` | lower | share of orders | orders the runtime refused as illegal, over orders issued (the invalid action rate) |
| `deadlines` | higher | share of objectives | objectives closed (any way but a timeout) before their deadline, over all objectives |
| `invalid` | lower | orders | orders refused as illegal |
| `llmRoutine` | lower | calls | large-model calls spent on work the cheap tool does (routine objectives): an unnecessary expensive operation |
| `llmCalls` | none | calls | large-model calls issued |
| `jevCalls` | none | calls | decision-model calls issued |
| `delegations` | none | delegations | delegations issued |
| `redelegated` | lower | delegations | delegations of an objective that had already been delegated once (a delegation loop) |
| `maxRetry` | lower | orders | the longest run of the same order failing again and again (repeated unnecessary retries) |
| `ctxUsed` | lower | context units | context added by operations over the episode (a full context is 1) |
| `ctxPeak` | lower | context units | the highest context fill reached |
| `contextEfficiency` | higher | successes per context unit | verified successes over context used (at least 0.1), the context efficiency |
| `objectives` | none | objectives | objectives that existed or were due in the episode |
| `nSuccess` | higher | objectives | verified, sound successes |
| `nUnverified` | lower | objectives | finished without a check (sound by luck or not) |
| `nWrong` | lower | objectives | finished with a hidden defect |
| `nTimeout` | lower | objectives | left open until the deadline or the end |
| `nAbandonRight` | higher | objectives | impossible objectives given up |
| `nAbandonWrong` | lower | objectives | possible objectives given up |
<!-- /generated:metrics -->

## What would change my mind

If the champion is significantly worse than the reference on the nominal benchmark, the first conclusion is that this controller, trained this way, does not reach the hand-written baseline in this game, not that the baseline is overfit. If it ties, the conclusion is parity, and the case for the learned controller is then about what it costs (a flat weight vector, a few microseconds, no engineering of the rules) and what it does outside the training distribution, not about the score.
