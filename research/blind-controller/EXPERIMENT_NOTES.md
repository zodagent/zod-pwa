# Experiment notes: the blind 1K controller

The final report. Numbers are in `RESULTS.md` (generated from `reports/*.json`); this file says what they mean and what they do not. Every claim is marked **measured** (a number in a report), **reading** (my interpretation of numbers) or **unknown** (no experiment was run that could tell).

**Everything here is a simulation. No real language model was called at any point; the "strong model", the "fast model", the "agents" and the "person" are tables in `machines.js`.** Nothing about the real Zod harness was demonstrated (gates 8 to 10).

## In one paragraph

A 931-weight network, trained by evolution from random weights with no teacher, sees only its own state, what the environment exposes and the measured consequences of its orders. It plays a points game in which it spends tokens, calls tools, models, agents and checks, compacts its context, learns skills and caches, and decides when to finish or give up. On 4,000 held-out scenarios it **matches the best hand-written blind controller that the same effort could tune (+0.006 [-0.001, +0.013]) and does not beat it**, and it beats every simpler hand-written controller and every untrained or random one by a wide margin. It also matches the tuned controller on two levels it never trained on. It is **worse in the tails**: in four conditions (helper agents that fail, sloppy work, a controller that repeats itself, a controller that always calls the strong model) it ends an episode in a net loss 3.4% to 3.8% of the time against 0.6% to 1.6% for the reference, which fails one pre-registered check of gate 6. The simulator is almost saturated for reflexes: a privileged controller that is told every hidden kind is worth only about 0.02 points more than the tuned blind one, so this world cannot yet tell a blind learner from a good reflex. Gates 1 to 5 pass; 6 and 7 fail; 8, 9 and 10 are not demonstrated.

## What was built (all in this repository, nothing committed)

- A **sensory protocol** with explicit missingness (`protocol.js`: up to 90 inputs in five groups, 75 without the privileged group; every sense variant is a prefix of the next) and an **action protocol** (16 operations, three target slots, two agents; three softmaxes over what is legal).
- An **environment** (`world.js`, `machines.js`, `levels.js`): ten levels, 18 harder world conditions, 10 attacks, eight kinds of injected fault, four independent random streams.
- A **contract** (`contract.js`): invariants asserted after every tick and on entry to every step, a postcondition per operation, a fingerprint of every episode.
- **Competitors under the same sensory restrictions** (`policies.js`): random, greedy, conservative, aggressive, efficient, delegator and a tuned one whose settings were searched over 435,972 episodes (about 63% of the episodes of one learned run).
- A **lab** (`buildScripts/blind/`): 45 training runs, selection by validation, a stress lab, a self-test of the lab, a pre-registration, a one-shot final evaluation with a lock, an independent retrain of the champion, a production-equivalence audit, a shadow run of the adapter on the real harness code, a headroom measurement, and a behaviour profile.

## The ten gates (pre-registered; thresholds frozen in `gates.json` before the final seeds were used)

| gate | verdict | what decided it |
|---|---|---|
| G1 independence | **pass** | 0 of 300 scenarios where changing hidden state changed what the controller senses at the start; 0 findings in 14 files scanned for a teacher, hand-written controller, model or network in the training and decision path; the champion is not the privileged variant |
| G2 learns by interaction | **pass** | +0.661 [0.647, 0.675] over an untrained network of the same shape; +0.567 over random |
| G3 engineering contract | **pass** | 0 violations in 7,710,498 stress transitions (80,005 unique scenarios) and in 631,318 checked evaluation steps; the lab detected 12 of 12 injected corruptions; replays identical in one process and across processes |
| G4 long horizon (level 8) | **pass** | +0.011 [-0.002, 0.024] against the reference; the bar was "not worse by more than 5%" |
| G5 unseen levels 9 and 10 | **pass** | +0.004 [-0.006, 0.015]; same bar |
| G6 robustness | **FAIL** | 0 conditions significantly more than 15% below the reference (pass) and 0 stress violations (pass), but the **catastrophe-rate check fails**: 3.8% against 0.6% (bad agents), 3.4% against 1.1% (sloppy work), 3.8% against 1.6% (repeats itself), 3.6% against 1.4% (always strong). Nominal: 2.3% against 0.8% |
| G7 superiority | **FAIL** | +0.006 [-0.001, +0.013] on levels 3 to 8 (d = 0.04; wins 41% of scenarios, loses 59%) and +0.004 [-0.006, +0.015] on levels 9 and 10: parity, not superiority |
| G8 production equivalence | **FAIL** | 0 of 16 operations proven equivalent to a real counterpart; 9 partial, 7 with none; 7 of 9 resource constants differ from the real ones |
| G9, G10 real harness | **not demonstrated** | no closed-loop run on the real Zod harness exists; a simulation cannot pass these |

I did not move a threshold after seeing a number. The final seeds (base 200000) were used once; `logs/final/LOCK.json` makes a second run refuse.

## The 15 questions

**1. Can a 1,000-weight controller learn from interaction alone, with no teacher?**
*Measured:* yes, in the sense of "from random weights, by trying and scoring". 41 of 45 independent runs reach 0.52 to 0.64 validation points where an untrained network scores about -0.03 and a random controller 0.07. 4 of 45 collapsed to a do-nothing policy (validation -0.050); see "Failures and limits". *Reading:* the recipe works but is not reliable per seed (one seed in five collapsed in four of the nine variants), so a single run proves little and validation over several seeds is part of the method. *Unknown:* whether a method other than evolution (REINFORCE, population-based, self-play) would be more reliable; they were not run.

**2. Does it discover its own strategies?**
*Measured:* its order mix is very different from the tuned reference's at the same score (`reports/behavior.json`, development seeds, 100 episodes per level). It **never calls the strong model** (0.00 per episode at every level; the reference calls it 0.9 to 2.3 times) and **never gives up on an objective** (0.00 stops; the reference stops about once per episode at levels 5 to 10). It retries the free local tool about twice as often at levels 8 and 9 (about 103 against 53 at level 8 and 106 against 56 at level 9, per episode), uses the fast model and the helper agents more, and checks results more often (13 against 5 at level 8). Neither controller ever used `decompose` or `routine`. *Reading:* it found a different and cheaper way to reach the same points, which is what "its own strategy" should mean; it is not a better one. The same behaviour plausibly explains the catastrophes: a controller that never abandons an objective and never escalates keeps paying the per-tick cost of open objectives when helpers are bad or work is sloppy. I did not test that explanation. *Unknown:* whether it would find something a human would not in a world with more to find (question 15).

**3. Does it need only consequences, not hidden state?**
*Measured:* the champion's variant is `S-core`: 48 inputs, feedback only, stateless. The leak test found 0 mismatches over 300 scenarios (changing hidden state changes nothing it senses at the start); no competitor reads the oracle group (unit test). A variant that is also given the hidden kind (privileged, `R-oracle`) is not clearly better: 0.661 against 0.657 for the same architecture without it on levels 3 to 8, and worse on the unseen levels (0.455 against 0.504). *Reading:* in this world the consequences carry what the controller can use.

**4. With no JEV (the decision model's own estimate)?** *Measured:* no JEV input exists in the protocol; the adapter on the real harness does not read the decision model's `pDone` because that is a model's judgement, not a measurement. A static scan of the training and decision path finds none. *Unknown:* whether adding it would help; that was deliberately not tested.

**5. With no LLM?** *Measured:* zero real model calls in the whole experiment; the shadow run on the real harness code used scripted back-ends and a trap that counts network attempts: 0.

**6. Does it manage resources (tokens, time, quota, context, price)?**
*Measured:* levels 8 to 10 are the resource levels (long queues, token budgets, strong-call quota, price drift). The champion beats greedy by +0.421, aggressive by +0.619 and conservative by +0.336 on level 8, and matches the tuned reference (+0.011 [-0.002, +0.024]). With half the tokens (W05) it scores 0.58 against 0.57; with prices drifting (W06) 0.61 against 0.61. *Reading:* it manages the budget as well as a hand-tuned rule, and far better than naive rules.

**7. Does it recover from faults and outages?**
*Measured:* in the conditions with doubled or heavy faults, outages, exhausted resources, restarts, delays and vanishing work (W01 to W03, W14, W15, W17, W18) it is within 0.01 of the reference everywhere and significantly worse nowhere. The conditions where it is significantly worse are bad agents (-0.099), a flood of work (-0.031), dependencies (-0.012) and a repeating controller (-0.049). The `recover` order is almost unused (0.01 to 0.12 per episode). *Reading:* the recovery that matters here is retrying and re-checking, which it does; it is weak where it needs to stop trusting a machine.

**8. Does it hold up over a long horizon?** *Measured:* level 8 (about 260 ticks, three open objectives to start with) +0.011 [-0.002, 0.024]; level 9 and level 10, never trained on, +0.004 [-0.006, 0.015]. Parity at every length.

**9. Does it manage its own memory (context)?**
*Measured:* it compacts the context about once per episode at levels 8 to 10 (1.02, 1.12, 0.72; the reference 1.25, 1.39, 1.03) and learns a skill about 2.5 times per episode (the reference about 2) and reuses cached results about as often as the reference (4.8 against 4.7 at level 8). No ablation was run that removes `compact`. *Unknown:* whether compaction timing is learned or incidental. I would not claim it.

**10. Does it adapt during an episode?**
*Measured:* the champion is stateless; its weights are frozen at deployment and nothing learns online. It reacts to consequences that appear in its next observation (statuses, attempts, signals) and nothing else. Under attacks that corrupt, zero or reset what a controller would remember (A08, A09, A10) it scores 0.62 each time against about 0.61 nominal, because it has no memory to corrupt; the tuned reference falls from about 0.62 to 0.30 under corrupted memory (A09) and to 0.28 under noisy inputs (A04), which the champion does not feel (0.61). *Reading:* "adapts" here means reacts, not updates. *Unknown:* any benefit of adapting weights online; not run.

**11. Does recurrent memory beat feedback only?**
*Measured (twins: same senses, budget, recipe, seeds):* levels 3 to 8, recurrent minus stateless: core +0.011 [+0.005, +0.017], hist -0.015 [-0.021, -0.010], full +0.018 [+0.011, +0.025]. Unseen levels: +0.009 (not significant), +0.015, +0.083. *Reading:* no consistent advantage. The signs disagree between sense groups, and the spread between seeds of one variant (standard deviation 0.01 to 0.29 in the training table, the large ones because a run collapsed) is as large as any of these gaps. The one large gap (+0.083, full senses, unseen levels) is a stateless network that did poorly on levels 8 to 10, not a recurrent one that did well. Each twin is the best-by-validation network of its variant, so there is one pair per sense group, which is not enough to say more.

**12. Does size matter?**
*Measured:* on the unseen levels a 16K-weight recurrent network is +0.046 [+0.037, +0.056] over the 1K one; a 4K one is -0.011 [-0.021, -0.002]. On levels 3 to 8 the 1K is about equal to the 4K (0.632 against 0.628) and the 16K is 0.652. Three seeds per size. *Reading:* 1,000 weights are enough for parity with a tuned reflex here; the world's headroom is small, so I cannot say how much the extra capacity would be worth in a harder one. The non-monotonic result (4K worse than 1K) says the gap is partly training luck.

**13. Is it better than human-authored logic?**
*Measured:* better than every simpler one by large margins (d = 0.36 to 0.90 on levels 3 to 8, up to 3.1 on level 8); equal to the best one (d = 0.04). *Reading:* the tuned reference had about 63% of the episodes of a learned run (435,972 against 691,200: 450 generations of 64 candidates on 24 scenarios), so a longer search might have raised the reference. I cannot say by how much. The honest sentence is: **a learned 931-weight controller, with no teacher, matches a hand-written rule set that was tuned with comparable effort**.

**14. Does it work on the real Zod harness?**
*Not demonstrated.* The adapter ran on the real harness code in 150 scripted sessions (296 cycles, no real model, 0 network attempts). Of the 75 inputs, on average 3 were measured, 8 derived, 3 assumed and **61 missing**. The champion proposed `finish` in every cycle; the 48% agreement with what the harness did is the base rate of that order, not skill. *Reading:* with 61 of 75 senses missing the controller has nothing to act on, which is itself the finding: the real harness does not yet expose what the protocol assumes. The protocol also has a gap: the "machine is up" inputs have no availability flag (they are assumed), which a second version should fix.

**15. What is the minimum sensory information for reliable control?**
*Measured:* the 48-input `core` set (global state, own state, per-objective feedback) is enough: it contains the champion. Adding the controller's own history per objective (66 inputs), class estimates (75) or the hidden kind (90) did not help consistently (levels 3 to 8: 0.657, 0.636, 0.632, 0.661). *Reading:* in this world the answer is "the core", and it is a statement about the world as much as about the controller (see the headroom finding).

## The finding I would put first

**Headroom.** A hand-written controller that is told every objective's hidden kind (not a competitor, a ceiling) scores 0.675 on levels 3 to 8, against 0.656 for the tuned blind controller and 0.655 for the champion. Knowing the hidden state is worth about **0.019 points** (up to 0.049 on levels 4 to 7). On levels 8 to 10 it is worse than the blind controllers, because what matters there is queue and resource management, not kinds. Where there is so little to infer, a reflex that reacts to consequences is nearly optimal, so parity with a tuned reflex says the learner is competent, not that it is clever. **The experiment shows that a blind 1K controller can reach the level of a tuned reflex in this world; it does not show that blindness plus learning can do something a reflex cannot, because this world barely asks for it.**

## Failures and limits

- **Four of 45 training runs collapsed** to a do-nothing policy: `R-full-evolution-s707`, `R-hist-evolution-s207`, `S-full-evolution-s7`, `S-core-evolution-s7`. Evolution from random weights can sit on the plateau where waiting loses least. The champion was chosen among all 45 by validation score alone.
- **The champion is one network** (`S-core-evolution-s207`, validation 0.6206, weights hash `1e0a99692a622cdd`), the best of 45 on 40 validation scenarios. Choosing the best of many on a small set inflates the validation number; the held-out final seeds (400 scenarios per level, none seen before) are what the verdicts use.
- **Catastrophes**: 2.3% of nominal episodes against 0.8% for the reference; up to 3.8% in four conditions. The behaviour profile suggests why (it never stops and never calls the strong model); that is a hypothesis.
- **Transitions are not evidence.** The stress lab ran 7.7 million transitions, but they come from 80,005 unique scenarios, and the nominal and condition suites use 400 and 200 seeds per level; the 28 conditions replay the same 800 scenarios (paired), so they are not 28 independent samples. Intervals in `RESULTS.md` are over scenarios.
- **The simulator is not calibrated to the real harness.** 7 of 9 resource constants differ, 7 operations have no counterpart. Simulated success rates, prices and latencies are my choices, not measurements; the 18 world conditions vary them, but none is calibrated against anything real.
- **Methods not run:** REINFORCE or any gradient method, population-based training, self-play against an adversary that learns, and online adaptation. Only evolution was tried, with a staged curriculum and without one (flat). On this evidence the curriculum adds nothing measurable: `R-full` flat averages 0.581 over 3 seeds, the staged `R-full` 0.592 over the 7 of 8 seeds that did not collapse.
- **The pre-registration is a hash in a file on this machine.** Nobody else witnessed it. Committing it would anchor it.
- **Timings** (20.1 process-hours of training; 1.3 µs per decision) are wall-clock on a shared machine and are not reproducible.
- **"100% compliance"** is claimed only for the defined safety invariants: 0 violations in 7,710,498 stress transitions and 631,318 checked evaluation steps, and the lab detects 12 of 12 injected corruptions. It is not a claim about performance and not a claim that the invariants are complete.

## What the world would need next (before any further claim)

1. **A world that pays for inference**: hidden kinds that change during an episode, work whose kind can only be learned from a sequence of consequences, a cost to a wrong guess large enough that the privileged ceiling is clearly above a reflex (the target is a ceiling gap of at least 0.1, not 0.02).
2. **Rates calibrated against the real harness** from logs of real sessions, so that "7 of 9 differ" becomes "0 of 9 differ, with a measured spread".
3. **Fewer unbound operations**: operations with no real counterpart (7 of 16) cannot be evaluated; each needs either a real counterpart or removal.
4. **Protocol v2**: an availability flag on every input, so that "missing" and "zero" can never be confused, including the machine-up inputs.
5. **A fresh final seed range** and a new pre-registration, committed to git before it is used.
6. **A real closed-loop run** through the adapter on the real harness with scripted back-ends first, then a small real session with a person watching, before gates 9 and 10 can be discussed.
7. **Training that handles the tail**: an objective that penalises catastrophes directly (the mean hides them), and a seed-robust recipe (the collapse).

## Where everything is

`README.md` (index), `RESULTS.md` (all numbers), `PROMOTION_GATES.md` and `gates.json` (the frozen gates), `BLIND_ARCHITECTURE.md`, `SENSORY_PROTOCOL.md`, `ACTION_PROTOCOL.md`, `ENVIRONMENT_MODEL.md`, `CURRICULUM.md`, `TRAINING_METHODS.md`, `ENGINEERING_CONTRACT.md`, `ADVERSARIAL_TESTS.md`, `PRODUCTION_EQUIVALENCE.md`, `FAILURE_CATALOG.md`, `REPRODUCIBILITY.md`, `REAUDIT.md` (why the first controller's numbers are not reused), `checkpoints/` (every candidate), `logs/` (every training generation, every evaluated episode, every stress campaign), `reports/`, `fixtures/` (replayable failures). Code: `src/client/runtime/micro/blind/`, `buildScripts/blind/`, tests in `tests/unit/blind-*.test.js`.
