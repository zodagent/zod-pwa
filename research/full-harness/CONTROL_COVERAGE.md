# Control coverage: how much of the harness System 3 runs, and the way to 98%

The goal, in the owner's words: System 3 (the small on-device network, the same size or smaller) takes the harness-level decisions; the decision model (System 1) and the chat model (System 2) are used only for what a small network cannot do (reading the request, writing words and arguments), so a run costs fewer model requests. This file defines "control" so it can be measured, says where the measure stands, says what stands in the way and in what order it can be removed. Evidence labels: **M** measured here, **S** simulation only, **U** untested.

## 1. What "98%" can mean

**Control coverage = the share of harness step decisions that System 3 makes.** A step decision is one cycle of the loop (`harness.js` `cycle`): which operation comes next (call a tool, answer, ask, plan, hand the step to the chat model, retry, wait, switch model, end the run). It is counted from the decision notes (`coverageOf` in `outcomes.js`): a cycle is System 3's when it took over (note field `ctl` > 0), System 2's when the chat model was consulted for the step, System 1's when the decision model's choice stood.

What is **not** in the denominator, by design, and stays outside System 3 whatever the training:

- **Content**: the words of a reply, the arguments a tool needs that cannot be read off the request, summaries, note text. A 931-weight network cannot write them; it can only decide *that* they are needed and *who* writes them.
- **Enforcement**: permissions, approvals, the secret and destructive-action rules, budgets. The model decides what it wants; code decides what it may do (`MODEL_CONTROL_ARCHITECTURE.md` §9). This is not a coverage gap to close; it is the boundary.

So "98% of harness-level control by System 3" is a claim about step decisions, and it is reachable only if System 3 also takes the biggest decision by volume, **which tool to call**, which today is System 1's.

## 2. Where it stands (M)

On the owner's installed PWA, 16 keyed cycles in 7 top-level runs (a handful of short read-only tasks, 2026-12-29): **System 3 decided 2 (12.5%), System 2 none, System 1 14.** A run took 3.6 model requests, 2.3 steps and 1.3 tool calls. The 2 were hand-offs to the chat model after a failed step, which is the old behaviour (`modelInCharge`); none of the new orders (retry, wait, switch, escalate) fired. Sixteen cycles show only that the measure works; they say nothing about a rate.

## 3. What stands in the way, in order of volume

| Decision | Share of step decisions (reading) | Who decides today | Can a 931-weight network own it? |
|---|---|---|---|
| Which tool next, and answer/ask/plan | the large majority | System 1 (reads the request text) | **Not as built.** The network has no text input. This is the bottleneck for 98%. |
| Continue, retry, wait, switch, escalate, finish, stop, defer | small today | rules, System 3 behind switches | Yes, shown only in simulation; on real runs it says "continue" |
| Reuse an earlier result, replay a plan that worked | small today | System 1 + a similarity rule | Yes in principle: a choice among named options |
| Compaction timing, recall memory, ask the person | rare | fixed thresholds, System 1 | Yes in principle (signals and choices) |

The simulated lab (`zod-blind-controller`) trains a controller on 16 abstract orders with no text at all; 7 of the 16 have no counterpart in the real harness, and on the real harness 61 of 75 inputs were missing (`MODEL_CARD.md`). So even in simulation the network is not yet the thing that runs the real loop.

## 4. The way, as steps that each have a number to pass

1. **Measure (done).** `coverageOf` and the outcome, gate and run notes. Baseline above. Every later step is judged by the coverage and by model requests per run on real use, not by claims.
2. **Same size, better training (running).** Experiment v2 in `zod-blind-controller` (branch `world-v2`): levels 11 and 12 pay for inference, 26 runs capped at 931 weights, pre-registered gates, one-shot evaluation. Success is stronger than the v1 champion at the same size on those levels without regressing on the old ones. Simulation only: it does not move step 5's number by itself.
3. **Bind the orders to the real harness.** Each simulated order gets a real counterpart (tool call, decision-model consult, chat-model consult, background agent, compact, finish, stop, ask, plan, reuse) with an equivalence test, or is removed. This is gate 8 of the lab (0 of 16 proven today). Without it a better simulated controller cannot be plugged in.
4. **Make the real harness expose what the controller senses.** The state store and the outcome notes exist; the 48 inputs must be filled from them (progress, failure and repeat counts, budget used, context fill, provider slow-downs, per-objective attempts) with a flag for each input that is missing, so "not known" is never read as zero. This removes the "61 of 75 missing" finding.
5. **Take the tool choice: a habit layer first, a text sensor second.**
   - *Habits (no new model):* a request fingerprint (normalised words hashed to a bucket) keyed to the tool sequence that worked before and the outcome notes. For a request System 3 has seen, it replays the sequence and consults System 1 only when the replay fails. This is the cheapest cost lever: repeated work needs no decision model and no chat model for the steps. Bounded by how repetitive the person's work is: **U**.
   - *Text sensor (a shared frozen encoder):* a small frozen sentence encoder (an extra download, not part of the 931 weights) gives the controller a few dozen numbers about the request, so it can score tools itself. Costs a second model on the device; honest about it: the controller stays 931 weights, the system is not.
6. **Promote one decision at a time**, by a gate on real runs: shadow first, then acting with the authority code unchanged, and only when agreement with and outcomes against the rules are measured. Order: wait/switch/retry (rare, safe), reuse and replay, compaction timing, plan or not, then tool choice. Each step's pass condition is written before it is run.
7. **Train on real outcomes.** The outcome notes (`cycle`, `outcome`, `gate`, `run`, joined by `episodesOf`) are the training data. About 50 cycles exist; a first useful fit needs thousands, so this waits for use. The lab must also learn from them offline (no online learning at deploy: the authority boundary and reproducibility assume frozen weights).

## 5. Cost, and what would count as success

Cost per run is model requests per run (today 3.6 on the sample above), split into System 1 requests (cheap: about $0.02 per 1,000 decisions on the vendor's test), System 2 requests (the chat model, the dear ones) and the rest. The targets are stated in terms of the measure, to be fixed before each step is run:

- Step 5 (habits) succeeds if, on repeated requests, the share of cycles with no System 1 or System 2 request rises and tasks still finish as often (no extra failures, no extra approvals asked).
- "98% of step decisions by System 3" is the end state only if steps 3 to 6 all hold; each step that fails is reported, not skipped.

## 6. Not claimed

No claim that System 3 can run the real harness today, that 98% is reachable, or that the cost falls: the only measured fact is the 12.5% baseline on 16 cycles. The simulated results are in `zod-blind-controller` and say nothing about the real harness. The enforcement boundary (permissions, approvals, budgets) is not a target for coverage and does not move.

## 7. What the games showed (2026-12-29; stand-in models, no real model, no credit)

Two games on the real loop, in `research/real-game` and `research/real-session` (notes and every log there). Both use scripted stand-ins whose numbers are my assumptions.

- **Step-level control buys accuracy, not savings.** A 920-weight player that learned to have the chat model check an answer the decision model doubts cut wrong answers from 22% to 7% (score +1.81 on 400 paired games) and spent +0.36 chat requests per game: the gate "no more chat requests" failed.
- **The levers that remove requests help a little.** With tools that take arguments, sessions of repeated tasks and costs by token class, a 922-weight player was more correct than the rules (0.889 against 0.799), used 9.6% fewer chat requests and 9% fewer decision requests, and cut cost per task by only 2.6% (gates: -10% cost and -10% requests; both missed, the second narrowly). Replay is the lever that works (about 4.4 replayed steps per eight-task session); render fires about once every two sessions because it is limited to the app's own look-only results. The biggest cost is the chat model's prompt on the requests that stay.
- **Next, by this evidence:** measure how repetitive real use is (the shadow habit notes), replace the stand-ins' numbers with measured ones, and look at the size of what is sent on each chat request before any further step-level control.

