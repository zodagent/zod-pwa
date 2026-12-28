# The blind architecture

**The hypothesis.** A tiny learned controller (about 1,000 weights) can operate an AI harness the way a bat navigates: it does not understand the machines around it, it acts, senses what happened, remembers, and adapts. The harness is its environment, its orders are its behaviour, the consequences are its feedback. It borrows no intelligence: not from JEV, not from an LLM, not from a hand-written teacher.

```
   +----------------------------+        orders (validated against what is legal)
   |  blind controller (1K)     |  ------------------------------------------>   trusted runtime  ---> environment
   |  its own weights, its own  |                                                  (the only thing
   |  memory; no model reasoning|  <------------------------------------------    that executes)
   +----------------------------+   own state, resources, what the environment
                                    exposes, the measurable consequences of orders
```

## What it may sense (`SENSORY_PROTOCOL.md`)

1. **Its own state**: previous orders and their outcomes, resources spent and left, what it has learned about each class of task from consequences.
2. **What the environment exposes**: the legal orders, the objectives and their deadlines, progress as reported, prices, which machines are up, which signal groups are being exposed at all.
3. **The consequences of its orders**: success or failure, cost, time, state change, completion, and defects that come back later.

It may **not** sense: a model's reasoning, classification or recommendation; a teacher's label; hidden simulator state (the true kind of a task, a hidden defect, an agent's real reliability, a future arrival). A test changes all of those and checks that nothing the controller senses moves.

## What it may order (`ACTION_PROTOCOL.md`)

Sixteen orders that stand for the machines of a modern harness: a free local tool, a fast model, a strong model, helper agents, verification, recovery, context compaction, finishing and giving up, learning a skill, splitting into sub-tasks, keeping and reusing results, starting a routine, asking the person, and waiting. Every machine has a **price and a latency it can see** and a **reliability it cannot**: it has to be learned from outcomes. An LLM, a decision model (JEV) or a tool are in this world just machines with a price, a delay and an unknown success rate.

## The three worlds

| world | what it is | status |
|---|---|---|
| A: training | a synthetic harness: ten levels of increasing difficulty, hidden state, delayed consequences, no model of any kind | built; the controller learns here, by evolution, from random weights |
| B: adversarial | the same protocol with faults at every transition (spurious failures, lost results, restarts, vanishing or re-prioritised objectives, lying progress, dependency changes, resource exhaustion) plus attacks on what the controller senses and on its memory | built; never trained on |
| C: the real Zod harness | the same protocol bound to the real runtime | **not achieved**: an adapter exists and was exercised on the real harness code with scripted model back-ends; the production audit finds that none of the 16 orders can be proven equivalent today (`PRODUCTION_EQUIVALENCE.md`) |

## What is deliberately not in it

- no imitation, no teacher, no hand-written controller in the training path (a test scans for it);
- no "kind" or "clarity" or "hint" input (v1 had them: `REAUDIT.md`);
- no reward computed from a hidden field: points come from completions, bounces that arrive later, deadlines, tokens, time and refused orders, all of which a runtime can measure.

## How to read the rest

`SENSORY_PROTOCOL.md`, `ACTION_PROTOCOL.md`, `ENVIRONMENT_MODEL.md` (the physics), `CURRICULUM.md`, `TRAINING_METHODS.md`, `ENGINEERING_CONTRACT.md`, `ADVERSARIAL_TESTS.md`, `PRODUCTION_EQUIVALENCE.md`, `PROMOTION_GATES.md`; then `RESULTS.md` (numbers), `EXPERIMENT_NOTES.md` (what they mean), `FAILURE_CATALOG.md`, `REPRODUCIBILITY.md`, `REAUDIT.md` (what was wrong with v1).
