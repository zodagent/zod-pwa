# Curriculum

Ten levels. A level changes the **environment**, never the senses: the protocol is the same on every level, and an order a level does not offer is simply not legal. Levels are cumulative up to level 8, which is the last one trained on. **Level 9 (adversarial) and level 10 (unseen combinations, with intensities outside the training ranges) are never trained on.** Scenarios are made from a seed and split by `seed mod 3` (train, validation, test); the generator refuses a seed that does not belong to the split asked for.

<!-- generated:levels -->
| level | name | ticks | tokens | objectives | operations offered | tool outage rate | price drift | faults | status |
|---|---|---|---|---|---|---|---|---|---|
| 1 | survival and resources | 30 | 6 | 1 | 5 | 0 | 0 | none | trained on |
| 2 | competing objectives | 40 | 8 | 3 | 7 | 0 | 0 | none | trained on |
| 3 | delayed consequences | 60 | 12 | 5 | 10 | 0.015 | 0 | none | trained on |
| 4 | partial observability | 60 | 12 | 5 | 12 | 0.015 | 0 | none | trained on |
| 5 | changing conditions | 60 | 12 | 8 | 15 | 0.03 | 0.06 | none | trained on |
| 6 | resource scarcity | 60 | 7 | 8 | 16 | 0.03 | 0.06 | none | trained on |
| 7 | failure recovery | 60 | 7 | 8 | 16 | 0.07 | 0.06 | spurious, delay, restart | trained on |
| 8 | long horizon | 300 | 7 | 31 | 16 | 0.07 | 0.06 | spurious, delay, restart | trained on |
| 9 | adversarial | 300 | 7 | 31 | 16 | 0.07 | 0.06 | spurious, delay, vanish, valueChange, lieProgress, restart, depChange | never trained on |
| 10 | unseen combinations | 84-312 | 3.2-9 | 8-36 | 16 | 0.025-0.138 | 0-0.15 | spurious, delay, vanish, valueChange, restart, depChange, lieProgress | never trained on |
<!-- /generated:levels -->

| level | what it adds |
|---|---|
| 1 survival and resources | one easy objective, a free tool, a fast model |
| 2 competing objectives | three objectives of different values, two kinds, strong models and verification |
| 3 delayed consequences | asynchronous strong calls and agents, hidden defects that come back, outages, recovery, context compaction, dependencies |
| 4 partial observability | values, progress or prices withheld on some episodes, noisy descriptors, a class tag that is often wrong, impossible tasks, asking the person, splitting |
| 5 changing conditions | price drift, a shift in the mix of kinds half way, skills, the cache, repeated tasks |
| 6 resource scarcity | a smaller budget, a small strong-call quota, drain, routines |
| 7 failure recovery | frequent outages, restarts, spurious failures, late results |
| 8 long horizon | 300 ticks, up to 28 arrivals, a backlog, repeated classes |
| 9 adversarial | lying progress, objectives that vanish, priorities that change, dependencies that change, heavier spurious failures and delays |
| 10 unseen combinations | a random mixture of every difficulty, some beyond anything trained on |

Training moves through the levels in four stages (1-2, 1-4, 1-6, 1-8), each starting where the last stopped; a "flat" ablation trains on all eight at once. A level is added only once the previous one is reproducible: the stress lab and the contract ran on every level before any training started.

## The untouched test set

Seeds are split by purpose in a ledger (`EXPERIMENT`: validation, dev, final). The final range is used once, after the champion and the gates are frozen.

<!-- generated:ledger -->
| purpose | split | seeds | rule |
|---|---|---|---|
| validation | val | 2000 .. 2039 | choose among candidates |
| dev | test | 40000 .. 40199 | exploratory: design and debug the suites |
| final | test | 200000 .. 200399 | confirmatory evaluation: run once, after the gates and the champions are frozen |
<!-- /generated:ledger -->
