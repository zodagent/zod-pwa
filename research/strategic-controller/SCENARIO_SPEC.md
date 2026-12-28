# Scenario specification

The strategy game is a **simulation written for this experiment**. Every rate in it is an assumption chosen by the author, not a measurement of any real harness, model or tool. A result about this game says nothing about real Zod use until the shadow-mode work in `REAL_HARNESS_ADAPTER.md` has real data to compare against.

An episode: a controller manages up to three open objectives at once, with a token budget, a time budget (ticks), a context that fills, a cheap local tool, a **decision model (JEV)** that costs little and reveals what an objective is, a **large model** that is strong and dear, two helper agents of different reliability, reusable skills and memory notes. It acts one order per tick.

## The simulated components (each one a table of numbers, never a model)

- **Large model (`use_llm`)**: succeeds with the kind's chance below; costs `1 × price scale` tokens; fills the context; unavailable during outages. *It is a probability, not a language model.*
- **Decision model, JEV (`use_jev`)**: **exact**: after one call the objective's kind is revealed without error and its clarity rises by 0.2; costs 0.1 tokens. The simulated JEV has no accuracy limit by default, which is unrealistic; the `G15-unreliable-jev` variant makes it name the wrong kind a quarter of the time. *It is a lookup of the true kind, not a model.*
- **Cheap tool (`execute`)**: succeeds with the kind's tool chance; free; fails entirely during a tool outage.
- **Agents (`delegate`)**: work in parallel for `ceil(work)+1` ticks and return a good result with their reliability (two agents, one weak one strong).

## What an objective is

<!-- generated:kinds -->
| kind | units of work | tool success | large-model success | starting clarity | skill adds to tool | deadline (ticks) |
|---|---|---|---|---|---|---|
| routine | 1 | 0.85 | 0.92 | 0.9 | 0.05 | 12 |
| semantic | 1 | 0.2 | 0.9 | 0.6 | 0.55 | 16 |
| ambiguous | 1 | 0.7 | 0.9 | 0.3 | 0.2 | 20 |
| delegable | 3 | 0.8 | 0.9 | 0.7 | 0.15 | 30 |
| impossible | 1 | 0 | 0 | 0.5 | 0 | 20 |
<!-- /generated:kinds -->

An objective of kind *impossible* can never be done (abandoning it is rewarded). The observation shows the kind only as a noisy number (`hint`) until the decision model has examined the objective. A finished objective carries a hidden **defect** with probability `max(0, 0.7 - clarity) + defect rate`: acting before understanding produces wrong results that only `verify` catches.

## Prices

<!-- generated:prices -->
| operation | tokens |
|---|---|
| `explore` | 0.1 |
| `use_llm` | 1 |
| `use_jev` | 0.1 |
| `delegate` | 0.2 |
| `verify` | 0.15 |
| `recover` | 0.05 |
| `skill` | 0.5 |
| `memory` | 0.05 |
| `consolidate` | 0.1 |
<!-- /generated:prices -->

Context added per operation: explore 0.05, execute 0.03, large model 0.12, decision model 0.02, delegate 0.02, verify 0.02, memory 0.04; consolidation removes 0.35. Above 0.9 the cheap tool works half as often; above 0.95 the large model cannot be called. Each open objective costs 0.04 per tick (time). A refused order costs 0.3.

## Reward

For an objective of priority p (worth 1, 1.5 or 2): finished, verified and sound **+10p**; finished unverified and sound +4p; finished with a defect **−4p**; abandoned and impossible +3; abandoned and possible −3p; left open at the deadline: partial credit 1.5p × progress share, or −2p with no progress. Plus tokens spent (−1 per token), time (−0.04 per open objective per tick), refused orders (−0.3). Nothing is paid for activity.

## The eight levels (what training saw, plus the unseen one)

Levels add one difficulty at a time. Scenarios are generated from a seed: `scenario(level, seed, split)`; the split is `seed mod 3` (0 train, 1 validation, 2 test) and the generator **throws** if a seed does not belong to the split asked for. Level 8 draws from outside the training ranges (dearer large model, more outages and defects, flipped agent reliabilities). Ranges below are the minimum and maximum over 30 scenarios.

<!-- generated:levels -->
| level | name | ticks | tokens | initial | arrivals | kinds | operations | dependencies | outage rate | defect rate | change rate | large-model price x | agents (sum of reliabilities) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | survival and efficiency | 30 | 4.5-5.5 | 1 | 0 | routine | 4 | no | 0 | 0 | 0 | 0.8-1.18 | none |
| 2 | which resource | 40 | 7.2-8.8 | 1 | 0 | routine, ambiguous, semantic | 7 | no | 0 | 0 | 0 | 0.82-1.18 | none |
| 3 | failure recovery | 50 | 7.3-8.7 | 1 | 0 | impossible, semantic, routine, ambiguous | 9 | no | 0.02-0.07 | 0-0.08 | 0 | 0.8-1.19 | none |
| 4 | several objectives | 70 | 12.6-15.2 | 3 | 0 | routine, ambiguous, impossible, semantic | 9 | yes | 0.02-0.07 | 0-0.08 | 0 | 0.8-1.2 | none |
| 5 | delegation | 80 | 14.4-17.6 | 3 | 0 | semantic, impossible, routine, delegable, ambiguous | 11 | yes | 0.02-0.07 | 0-0.08 | 0 | 0.82-1.17 | 1.45 |
| 6 | long-running | 160 | 25.5-30.8 | 2 | 6 | ambiguous, semantic, delegable, routine | 13 | yes | 0.02-0.07 | 0-0.08 | 0.015 | 0.8-1.18 | 1.45 |
| 7 | contested | 160 | 20-24.2 | 2 | 6 | semantic, ambiguous, routine, delegable | 13 | yes | 0.03-0.1 | 0-0.07 | 0.015 | 0.82-1.18 | 1.45 |
| 8 | unseen | 160 | 20-24.2 | 2 | 6 | routine, delegable, ambiguous, semantic | 13 | yes | 0.13-0.2 | 0.12-0.18 | 0.03 | 1.65-2.19 | 1.25 |
<!-- /generated:levels -->

Training uses levels 1 to 7 on the train split only. Level 8 is never trained on.

## Random streams

World events (arrivals, outages, requirement changes, agents finishing) come from one stream; action outcomes from a second; observation noise from a third. The world is therefore identical whatever a controller does, which is what makes paired comparisons fair.

## What the game does not model

Real token counts and prices, real latency, the content of any task, tool diversity (one cheap tool), learning by the agents, correlated failures, adversarial users, and everything a real harness has that the 13 operations do not express (`REAL_HARNESS_ADAPTER.md` lists the gap).

## Limitation found by using it

The economics of this game, as I set them, make a narrow set of operations worth using. Both the champion and the tuned reference use about eight of the thirteen (execute, wait, verify, finish, the large model, delegate, consolidate, and for the champion a little skill-making); the decision model, recovery, memory and exploring are close to unused (0-1%, except the reference's 9% exploring). The 31 variants and 20 hostile conditions therefore test the controller's judgement about those eight, not about the thirteen. A richer game, with longer horizons where skills and notes pay for themselves and outages where recovery matters, would be needed to say anything about the rest.
