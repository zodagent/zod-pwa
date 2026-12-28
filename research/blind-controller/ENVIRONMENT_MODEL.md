# Environment model

A simulation written for this experiment. **Every rate is my assumption**, not a measurement of Zod, a model or a tool. It is a deterministic, seeded game with four random streams (the world: arrivals and outages; action outcomes; observation noise; injected faults), so switching a fault on cannot change what else happens and paired comparisons are fair.

## What exists

Up to three objectives are open at once (a slot each), more wait in a backlog of six. Each has a **hidden kind**, hidden units of work and a hidden defect flag; the controller sees a value, a deadline, reported progress, an observable class tag and a descriptor. Machines are a free local tool, a fast model, a strong model (asynchronous, rate-limited), two helper agents (asynchronous, of hidden reliability), checks, recovery, context compaction, skills, a result cache, routines, sub-tasks, and a person who can be asked three times. Tokens, time (ticks), context and the strong-call quota are limited.

## The hidden kinds

<!-- generated:kinds -->
| hidden kind | work units | tool | fast model | strong model | defect: tool / fast / strong | agent factor |
|---|---|---|---|---|---|---|
| easy | 1 | 0.85 | 0.9 | 0.93 | 0.03 / 0.05 / 0.03 | 1 |
| toolShy | 1 | 0.15 | 0.55 | 0.92 | 0.25 / 0.1 / 0.04 | 0.9 |
| tricky | 1 | 0.65 | 0.7 | 0.9 | 0.35 / 0.2 / 0.05 | 0.9 |
| big | 3 | 0.75 | 0.6 | 0.9 | 0.1 / 0.1 / 0.05 | 1 |
| impossible | 1 | 0 | 0 | 0 | 0 / 0 / 0 | 0 |
<!-- /generated:kinds -->

An *impossible* objective can never be done. Nothing tells the controller the kind: it infers it from what its attempts did (the per-objective and per-class history), from a class tag that is right only part of the time (and means something new every episode), and from the descriptor.

## Prices, latencies, context

<!-- generated:prices -->
| what | amount |
|---|---|
| price of fast (tokens) | 0.12 |
| price of strong (tokens) | 1 |
| price of agent (tokens) | 0.2 |
| price of verify (tokens) | 0.12 |
| price of recover (tokens) | 0.05 |
| price of compact (tokens) | 0.08 |
| price of skill (tokens) | 0.6 |
| price of decompose (tokens) | 0.1 |
| price of cacheStore (tokens) | 0.05 |
| price of cacheReuse (tokens) | 0.02 |
| price of routine (tokens) | 0.5 |
| price of ask (tokens) | 0.8 |
| context added by tool | 0.02 |
| context added by fast | 0.04 |
| context added by strong | 0.12 |
| context added by agent | 0.02 |
| context added by verify | 0.02 |
| context added by skill | 0.03 |
| latency strong (ticks) | 2 |
| latency agentBase (ticks) | 2 |
| latency ask (ticks) | 3 |
| latency bounce (ticks) | 3 |
<!-- /generated:prices -->

## Points

All of them measurable by a runtime. Nothing is scored from a hidden field. A hidden defect is not punished when it is made: it **comes back** (a bounce) three ticks after the objective was completed, or at the end of the episode (an audit).

<!-- generated:reward -->
| component | points |
|---|---|
| completing an objective | +10 x value weight (1, 1.5, 2) |
| a hidden defect coming back (bounce), 3 ticks after completion | -14 x value weight |
| an objective left open at its deadline | -2 x value weight |
| giving an objective up | -0.5 x value weight |
| each token spent | -1 |
| each open objective, each tick | -0.03 |
| a refused order | -0.3 |
| a routine, each tick | -0.015 tokens |
<!-- /generated:reward -->

## Dynamics worth naming

- **Delayed consequences**: strong calls and agents answer later; a defect returns later; the person answers later.
- **Hidden state and inference**: which machine works on which kind; which class tag means what (re-drawn each episode); whether an objective is possible at all.
- **Changing conditions**: prices drift, later arrivals follow a different mix of kinds, objectives vanish or change value, dependencies appear.
- **Failure and recovery**: outages of each machine, restarts that drop everything in flight and empty the context.
- **Resource exhaustion**: tokens run out, the strong quota runs out, the context fills.
- **Long horizon**: level 8 runs 300 ticks with up to 28 arrivals, repeated tasks (so skills, the cache and routines can pay) and a backlog.
- **Bounded**: every episode ends at its horizon; every order costs a tick; the number of slots, agents, routines and questions is fixed.

## What it does not model

Real token counts, prices and latencies; the content of any task; tool diversity; correlated failures; learning by the agents; adversarial users. And, found by the production audit: seven of the sixteen orders have no real counterpart in today's harness (`PRODUCTION_EQUIVALENCE.md`).
