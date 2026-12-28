> **Superseded.** These are the notes of the earlier lab (before the engineering contract), run on a simulator that had three defects (see `../FAILURE_CATALOG.md`). Kept as history; its numbers are not used. The current notes are `../EXPERIMENT_NOTES.md`.

# Experiment notes: what was found, what failed, what is not shown

Measurements are in `results/results.md` (benchmark), `results/feature-importance.md`, and `results/ckpt-*.json` (every candidate). Everything is simulation: a game I wrote, on rates I assumed. Nothing here says how the controller would do on real Zod use.

## The answer to the central question, as measured

A 954-parameter recurrent policy, trained from scratch by curriculum evolution, **plays this game as well as the strongest hand-written strategist I could build, and far better than the simple controllers and the model of today's harness.** It does not clearly beat the tuned strategist:

- Lab test (100 scenarios per level, mean ±95% CI, paired against the tuned heuristic): L4 -0.5 ±1.6, L5 -1.0 ±2.6, L6 -3.3 ±3.5, L7 +2.7 ±3.2, L8 +3.5 ±5.0. All within noise.
- Promotion gate (400 fresh paired scenarios, levels 4 to 7, pooled): **+1.90 ±1.44**, better on 50% of scenarios. A small edge in the mean, not a win in most scenarios. The gate was written after I had seen the lab results, so it is not pre-registered.
- Against the simple rules and the LLM-first model of today's harness, +75 to +110 on the long levels. That model is *mine* (the large model does everything and declares done), not a measurement of Zod.

So the research question is answered in this form: a 1K policy can learn to operate this simulated harness at the level of a carefully tuned scripted expert. Whether it can exceed it is not shown here. The earlier always-on game, where the expert was weaker relative to the headroom, gave a clear gain; this game gives parity. That difference is a property of the games.

## What was found along the way

1. **A missing observation looked like a capacity problem.** The first 1K imitation trailed its teacher badly on levels 4 and 5, and a 4K network did no better. A confusion table showed the network abandoning 43 objectives the teacher abandoned 6 of: the teacher decided "abandon" from whether JEV had already examined the objective, which it read off the legal-action list the network never sees. Adding a per-objective `known` flag to the observation fixed it (the 1K network's wrong abandons on level 4 fell from 43 to 20 over 60 scenarios, against 8 for the teacher). Lesson: before scaling a model, check that the teacher uses nothing the student cannot see.
2. **The hand-written baseline needed tuning to be a fair bar.** A random search over its seven knobs raised it from 29 to 38 on level 5 and from 81 to 93 on the unseen level. All claims are against the tuned one.
3. **Method comparison (1K recurrent, three training seeds, validation score, 1.0 = default heuristic):**

| method | seed 7 | seed 107 | seed 207 | mean |
|---|---|---|---|---|
| imitation of the tuned heuristic | 0.974 | 0.918 | 0.933 | 0.942 |
| imitation + evolution | 0.975 | 0.987 | 0.950 | 0.971 |
| imitation + evolution + REINFORCE | 0.991 | 0.982 | 0.959 | 0.977 |
| **evolution from scratch (curriculum)** | 1.008 | 1.010 | 0.981 | **0.999** |
| REINFORCE from scratch | 0.811 | 0.745 | 0.704 | 0.753 |

   Imitation is not needed; evolution from scratch is best and most stable. A policy gradient alone does poorly (and after evolution it helped the 1K a little, hurt the 4K and the 16K). The spread across seeds is the stability measure: about 0.03 for evolution, 0.06 for imitation.
4. **Capacity: no evidence that more helps, but this is not a fair test.** 4K and 16K chosen candidates scored 0.985 and 0.976 on validation; on the test set they are level with the 1K. But the 1K was the best of 15 candidates picked on validation, while 4K, 16K and the stateless control each had 2, the 16K had a third of the generations, and no larger network was evolved from scratch (the best method at 1K). The 1K has a selection advantage the others do not. The honest reading: larger networks were not needed to reach parity; it was not shown that they cannot do better.
5. **Memory (recurrence) is not clearly needed here.** A stateless 1K net (962 trainable weights; its unused recurrent block is not counted) scored 0.968 against 0.975 for the recurrent one at the same seed and method; on the test set it is level except level 4 (27.2 against 30.0, intervals overlap). The feature-importance run shows why it can get by: `consecFails` and `lastResult` hand it the recent history explicitly.
6. **What the evolved policy relies on** (`results/feature-importance.md`, points of score lost when an input is set to 0): `timeLeft` 13.1 (it uses the clock to sequence its work, which is a little suspicious as a strategy and is not tested for brittleness), `consecFails` 6.2, `lastResult` 5.6, the objective hints 5.7, clarity 2.3, urgency 1.7, progress 1.6. About a dozen inputs cost nothing to remove or helped slightly (priority, status, known, freeAgents, resolved): redundant for this policy in this game. They were not pruned; pruning would change the input count and every parameter budget.
7. **It reaches parity less tidily than the rules.** The learned 1K takes more refused-or-failed operations (23% of its actions against 9% for the tuned heuristic) and uses the large model on routine work 0.22 times per episode (the heuristic: 0), and still ties on score. It shows 86% recovery against 80%, slightly faster time to a verified success (7.2 against 8.9 ticks), and the same verification discipline (every finish verified, no wrong finishes).
8. **Reward hacking did not pay.** Seven policies that farm the score (finish at once, verify forever, explore forever, spend the large model, abandon everything, wait, issue refused orders) all scored far below the competent controllers: the best, finishing without checking, reached about a quarter of the tuned heuristic's score on level 6 and less on the shorter levels. Several score above random on some levels, because random is itself poor there, and finishing at once slightly exceeds the simple rules on levels 3 and 5 (2.3 against 1.7, 2.8 against 0.2) since the simple rules also finish unchecked. The score also separates verified, unverified, wrong, failed, partial and abandoned outcomes, each logged on its own. That is a test of this reward against these seven attacks, not a proof there is no exploit.
9. **The runtime mapper covers little of the real harness yet.** `viewFromRun` produces a valid observation from a real run's budget, model-call count, plan parts, dependencies and history, and lists which numbers are real (time and token budgets, failures, dependencies, resolved share) and which are defaults (priority, progress, clarity, hint, known, agents, skills, notes). A controller fed mostly defaults would be playing a different game. Wiring needs those numbers measured.

## Definition of done: where each item stands

| Item | Status |
|---|---|
| 1,000-parameter budget independently verified | Yes: counted from the weights (954), asserted in tests and in the promotion gate |
| Bounded structured observations | Yes: schema v1, clamped, validated each tick in tests |
| Valid strategic actions | Yes: three heads over legal entries only; zero refused orders on every test |
| Deterministic, reproducible simulator | Yes: three seeded streams, replay test, scenario split enforced by the generator |
| Training measurably better than random | Yes: +4.7 to +125 per level |
| Evaluated against rule-based and existing controllers | Yes, with the caveat that "existing controller" is my model of it |
| Unseen scenarios tested | Yes: level 8 and the shifted split |
| Failure recovery measured | Yes (recovery rate) |
| Resource management measured | Yes (tokens, time to success, deadlines, unnecessary actions) |
| LLM and JEV selection measured | Partly: tokens, large-model calls on routine work, decision-model counts exist in the measures; no per-kind breakdown report |
| Verification and stopping tested | Yes (verification rate, wrong rate, hack policies) |
| Runtime safety boundaries enforced | Yes: authority tests hold for arbitrary weights |
| **Runs through the real Zod runtime** | **No.** A mapper, authority and shadow mode exist and are tested against synthetic runs; nothing is wired into the live harness, and the live harness has no legal-action list to give it |
| All tests pass | See the commit message |
| Results documented honestly | This file and `results/results.md` |

## Not done

- No shadow-mode run against the real harness; no controlled execution; no comparison with real human decisions. No human benchmark.
- No PPO, no actor-critic, no model-based planning, no offline RL (no real logs), no league *training* (the league is an evaluation panel), no gated-recurrent variant, no input pruning.
- No larger network was trained from scratch or for as many generations; no seed variation beyond the 1K (the 4K, 16K and stateless have one seed).
- The curriculum stages were not ablated (all-levels-at-once was not compared).
- Feature importance is by zeroing one input; correlated inputs can hide each other.
