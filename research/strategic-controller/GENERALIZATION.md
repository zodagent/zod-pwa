# Generalization

The question is whether the 1K controller learned **a strategy** or **the simulator**. It was trained on levels 1 to 7 of the game as generated, and nothing else. Everything here is outside that: each variant moves one axis of the world beyond what training saw, or breaks a regularity the controller might have memorised, and the controller is compared, on the same scenarios, with the reference hand-written controller (which has no training to memorise anything with).

Reading the results: a hand-written controller embeds its author's understanding of the game and degrades when the game changes in ways the author did not expect; a learned one embeds whatever regularities were in its training data. Neither is expected to be immune. The informative quantity is the **difference** between the two on each variant, with its interval, and whether the champion's *degradation from nominal* is larger than the reference's.

## The variants

<!-- generated:generalization -->
| id | axis | what changes |
|---|---|---|
| `G01-crowded` | objective count | about 6 more objectives arrive over the episode |
| `G02-sparse` | objective count | half of the arrivals never come |
| `G03-tokens-half` | resource budget | half the token budget |
| `G04-tokens-double` | resource budget | twice the token budget |
| `G05-short` | time budget | 70% of the time |
| `G06-long` | time budget | 150% of the time |
| `G07-no-dependencies` | dependencies | no objective waits for another |
| `G08-many-dependencies` | dependencies | nine in ten objectives wait for the one before |
| `G09-no-outages` | failure rate | no outages |
| `G10-many-outages` | failure rate | outages four times as often, plus a base rate |
| `G11-weak-tool` | failure rate | the cheap tool works 40% less often |
| `G12-sloppy-work` | failure rate | 15 more points of hidden-defect rate |
| `G13-blurry-hints` | information | the kind hint is three times as noisy |
| `G14-clear-hints` | information | the kind hint is exact from the start |
| `G15-unreliable-jev` | information | the decision model names the wrong kind a quarter of the time |
| `G16-urgent-mix` | priorities | most objectives are top priority |
| `G17-minor-mix` | priorities | most objectives are low priority |
| `G18-no-large-model` | tools | the large model is not available |
| `G19-no-delegation` | tools | no helper agents |
| `G20-no-decision-model` | tools | the decision model is not available |
| `G21-no-investment` | tools | no skills and no memory |
| `G22-no-recovery` | tools | no recover operation |
| `G23-llm-outage` | shock | the large model goes down at tick 8 for 20 ticks |
| `G24-price-spike` | shock | the large model becomes four times dearer at tick 12 |
| `G25-agents-fail` | shock | every agent becomes unreliable (15%) at tick 10 |
| `G26-deadlines-cut` | shock | every open deadline moves 8 ticks closer at tick 15 |
| `G27-priorities-flip` | shock | what mattered least matters most at tick 18 |
| `G28-cheap-large-model` | prices | the large model costs a quarter of the usual |
| `G29-dear-large-model` | prices | the large model costs three times the usual |
| `G30-swapped-mechanics` | mechanism | what is easy for the tool and what needs the large model are exchanged between kinds (routine <-> semantic) |
| `G31-rotated-mechanics` | mechanism | the four workable kinds take each other's tool, large-model and skill rates in a rotation |
<!-- /generated:generalization -->

All run on levels 4 to 7 (n scenarios each, paired by seed), on top of the standard scenario of that level, by `variants.js` (pure functions of the scenario; a variant never touches the controller, the schema or the reward).

## The two tests aimed squarely at "memorised the simulator"

1. **Mechanism change (`G30`, `G31`).** The labels the controller sees stay (the kind hint still says routine, semantic, ...), but what each kind *is* changes: which kinds the cheap tool can do, which need the large model, which gain from a skill. A controller that learned "hint value -> operation" has learned the old mechanics and will pick the wrong tool; one that learned to read its own recent failures (`lastResult`, `failures`, `consecFails`) can recover. The hand-written controllers also hard-code the old mapping, so the comparison measures who loses *more*.
2. **Presentation invariance (`P1`-`P3`).** The order of the three objective slots is arbitrary. The same scenario is shown with the slots permuted (observation and legal list permuted, the answer mapped back). A strategist should not care. A policy that learned "slot 0 is usually the urgent one" will. Gate G5: at most 5% score lost.

## Where the controller was trained, to compare against

Level 8 (unseen) is outside training in a fixed way: the large model 1.6-2.2x dearer, outages 0.12-0.20, defects 0.12-0.18, shorter deadlines, flipped agent reliabilities. It is part of the nominal benchmark; the variants above move one axis at a time.

## Pass criteria (pre-registered, gate G5)

- averaged over all variants, the champion is not worse than the reference by more than 5% of the reference's score;
- at most three variants where it is significantly more than 15% below the reference;
- showing the slots in another order costs at most 5% on each of the three permutations.

Reported separately, never gating: whether the champion is *better* than the reference on average over the variants (hypothesis H2), and on how many variants.

## What the final run showed

- Across the 31 variants the champion's lead over the reference is almost the same as on the nominal benchmark (+1.4) on most of them; the lead grows where the reference is fragile (agents fail, no delegation, sloppier work) and turns into a deficit where the champion lacks information (a large model made dear, which it cannot see: `G29`, and `G10`/`G11` against `greedy`). It is significantly worse than the reference on one variant and significantly better on 24 (`RESULTS.md`).
- **Against the best hand-written controller per variant** (an after-the-fact choice that favours the baselines) the champion is ahead on 22 of 31 and behind on 9, by up to 5.1 points (`G01-crowded`, where `greedy` does best).
- **Level 8 (unseen)**: champion 94.7, reference 92.1, `greedy` 95.0, stateless 96.0, 4K 93.7, 16K 94.6: parity, no sign of memorisation hurting it there.
- **Mechanism swaps (`G30`, `G31`)** cost the champion 0.2 and 0.3 points (the reference 0.8): it did not collapse when the kinds changed what they mean. This is weaker evidence than it looks: both the champion and the reference lean on the large model and on agents, whose success rates do not depend on the kind, so swapping the cheap tool's rates only touches part of what they do. A harder mechanism test (changing the agents' and the large model's rates by kind too) was not run.
- **Slot order is not irrelevant to the champion**: showing the objectives in another order costs it 1.3 to 1.8 points (about 2%); the hand-written controllers lose nothing. That is a small but real sign that part of what it learned is tied to the simulator's slot conventions rather than to the objectives. It passes the pre-registered 5% bound.
