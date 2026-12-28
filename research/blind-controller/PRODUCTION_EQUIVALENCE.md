# Production equivalence

The requirement: the simulator and the real harness must agree on action semantics, state transitions, resource accounting and feedback; otherwise nothing a controller learns in the simulator can be said to transfer. This file is the audit of that requirement against the real Zod code (`src/client/runtime/browser-hub/`), produced by `buildScripts/blind/equivalence.mjs` (`reports/production-equivalence.json`).

## The finding

**None of the 16 orders can be shown equivalent today.** Nine have a partial real counterpart whose semantics differ; seven have no real counterpart at all, so the simulator teaches the controller an environment the real harness cannot offer. This is why gates 8 to 10 are reported as not demonstrated.

## Order by order

<!-- generated:equivalenceOps -->
| order | what it would be in the real harness | status | differences |
|---|---|---|---|
| `wait` | the loop goes round again without a step | partial | production has no explicit "wait": a cycle always takes a step or ends |
| `tool` | a local tool call (a step the decision loop runs and whose result says ok or failed) | partial | outcome ok/failed is observable; the tool price and the chance of success are not known to be what the simulator assumes; the simulator has no tool-specific outage that production would report |
| `fast` | a decision-model call used as a worker | unbound | production uses the decision model to DECIDE the next step, never to do the work: there is nothing to bind |
| `strong` | a chat-model turn (the step drafted by the large model; at most 3 consultations per run) | partial | production has no per-window quota; latency and price are real and unmodelled; a consultation changes the run, not an objective |
| `agent` | a background agent run (agents.js) | partial | production agents may only LOOK (reading, searching): they cannot change anything, the simulator's agents do the work; up to 3 agents, not 2 |
| `verify` | a read-only check step | unbound | production has no verification operation and no verified state; a check would be one more tool call with no special meaning |
| `recover` | clear an outage | unbound | production has no outage model and no recover operation |
| `compact` | compress the context window | unbound | production compresses automatically at about 70% of the window (compress.js); the controller cannot trigger or postpone it |
| `finish` | an "answer" decision that ends the run | partial | production ends the whole run, the simulator one objective of several |
| `stop` | ending the run without an answer | unbound | production has no per-objective give-up; the nearest is an "ask" |
| `learn_skill` | writing a skill file (library.js skills/*.md) | unbound | a skill is text a person or the decision model can mention; there is no measurable effect on later success rates to bind to |
| `decompose` | a plan: split the job into parts (planner.js) | partial | production parts are ordered by dependency and run together up to 3; the simulator's sub-tasks come from free slots; a plan is chosen by the decision model, not ordered |
| `cache_store` | saving a plan that worked (plans.js) | partial | production saves automatically after a fully successful plan |
| `cache_reuse` | reusing a saved plan or an earlier tool result (plans.js, policy-host.js reuse) | partial | production reuses only on a clear yes from the decision model (80%), which the blind controller must not depend on |
| `routine` | a routine (routines.js), run by the daemon on a schedule | unbound | a routine exists only with a paired daemon; it is a file, not an order with an immediate effect |
| `ask_person` | asking the person (an "ask" decision, a confirm event) | partial | production asks only when the decision model decides to; the simulator's question has a price and a quota |
<!-- /generated:equivalenceOps -->

## Resource accounting

<!-- generated:equivalenceConstants -->
| quantity | simulator | production | where it was read | equal | note |
|---|---|---|---|---|---|
| objectives worked at once | 3 | 3 | planner.js LIMITS.together | yes | parts of a plan that run together |
| sub-tasks one split can make | 3 | 6 | planner.js LIMITS.parts | **no** | the simulator splits into free slots only (at most 3); the harness allows up to 6 parts |
| depth of sub-tasks | 1 | 2 | planner.js LIMITS.depth | **no** | the simulator has one level of sub-tasks |
| helper agents at once | 2 | 3 | agents.js MAX_RUNNING (source text) | **no** | the harness runs up to three background agents |
| same step repeated before the run is ended | none | 4 | policy-host.js STUCK_AT (source text) | **no** | the harness ends a run that repeats a step; the simulator only measures the longest retry |
| asks of the chat model per run | 3 | 3 | harness.js MAX_CONSULTS (source text) | yes | consulting the chat model is the nearest real thing to a strong call; the simulator rate-limits strong calls per window instead |
| model calls per run | none | 80 | budget.js DEFAULTS.calls | **no** | the harness budgets model calls, seconds and steps; the simulator budgets tokens and ticks |
| seconds per run | none | 300 | budget.js DEFAULTS.seconds | **no** | the simulator has ticks, not seconds |
| steps per run | none | 40 | budget.js DEFAULTS.steps | **no** | the simulator ends at its horizon T |
<!-- /generated:equivalenceConstants -->

## What the real harness gives the sensory protocol

The adapter (`src/client/runtime/micro/blind/adapter.js`) builds the sensory vector from what a real run exposes: the budget (model calls, seconds, steps), the harness's record of model calls (kind and duration), the outcomes of the steps already taken (the text of the history says "ok" or "failed") and the clock. It does **not** read the decision model's estimate that the objective is done (`pDone`): that is a model's judgement, and the blind controller must not depend on it, so progress is reported as unavailable. Everything else the protocol asks for is missing: values, descriptors, prices, quota, context, agents, skills, the cache, routines.

`buildScripts/blind/shadow-lab.mjs` ran the real harness code (the page's agent loop, tools, budget and policy host) with scripted stand-ins for the model back-ends (**no real model**), the champion watching through the adapter and never acting; `RESULTS.md` has the coverage and the proposals.

## What would have to change for gate 8

1. **Choose the vocabulary from the harness, then build the simulator from it**: keep only orders with a real counterpart (the local tool, a chat-model consultation, a plan with parts, finishing, asking the person, waiting, reusing a saved plan, a read-only agent), and drop or re-define the rest.
2. **Add to the harness** what the controller would need: a lister of legal actions; a measured progress signal that does not come from a model (for example, parts of a plan done); a verification step with a result; a token count; a context fill; agent availability.
3. **Calibrate** the simulator's rates (success chances, prices, latencies) from real runs, and then write a **differential test** for each operation that feeds the same state and order to both and compares the resulting state, the cost and the feedback. None can be written until 1 and 2 are done.
4. **Add availability flags** to the sensory protocol (version 2) so that a signal the harness cannot give is never "assumed".

## What was and was not shown

Shown: the adapter works on the real harness code and never acts; the constants listed above, read from the production source, differ from the simulator's in seven of nine cases; the controller trained on the simulator, fed this adapter, senses a few measured and derived signals and 0 for most of the rest. Not shown: that the simulator's physics resemble the harness's, or that any closed-loop control of the real harness works. The production gates are not passed.
