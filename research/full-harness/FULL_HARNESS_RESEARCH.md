# Can a tiny trained model be the intelligence that operates the whole Zod harness?

Research mission, findings. Read with: `EXISTING_HARNESS_AUDIT.md` (what the code does), `JEV_UNIVERSAL_CONTROLLER.md` (protocol), `MODEL_CONTROL_ARCHITECTURE.md` (design), `TRAINING_AND_EVALUATION.md`, `MIGRATION_ROADMAP.md`, `RESEARCH_REFERENCES.md`.

Scope of this phase: investigation only. No implementation code and no existing file was changed. Nothing was run against a real model or real users. Evidence labels used throughout: **D** demonstrated in this repository, **S** simulation only, **T** theory or literature, **U** untested.

## 1. The answer, first

> Can we build Zod so that a tiny trained model is genuinely the intelligence operating the entire harness, rather than a collection of tiny models assisting a traditionally programmed harness?

**Partly, and in a narrower form than the brief states it. Not yet demonstrated in any form that touches real use.**

1. **As the controller of operations: theoretically yes, practically plausible, demonstrated only in simulation.** Choosing the next operation, which tool, whether to reuse, wait, retry, delegate, recall or stop is a decision problem over named options. Nothing in theory prevents a small network from doing it (POMDP policies, options, learned controllers). In this repository one tiny network beat the hand rules on step decisions in simulation (−3.505 against −4.399) and a 139-weight network did something useful on unseen task families after four rounds of repair (`REUSE.md`). Both are **S**.
2. **As the only intelligence: no.** Understanding what a person wants, deciding whether a result *means* the objective is met, writing arguments, answers, summaries and notes needs language. A tiny network over operational numbers cannot supply it. The achievable form is a tiny controller plus **content producers** (an extractor, a copy mechanism, a small local language model, a large remote one) that the controller consults. Control moves; language capability does not disappear.
3. **A premise to correct:** in the decided mode the LLM already does not own the loop. The decision model ("Jev", remote, typed answers) chooses each step, judges done and stuck, and runs the gate; the chat model writes words and the arguments the decision model could not read (`EXISTING_HARNESS_AUDIT.md` §0). So the real research question is *how much of what the remote decision model and the hand-written code do can be taken over by a local tiny controller without losing quality or safety*, and *which responsibilities nobody models yet can be added*.
4. **The blocker is data and observation, not network size.** There is no state layer, no log of candidates and outcomes, no completion evidence outside planned runs, and no way to learn from use. The CPU cost of a controller is negligible (§7); the language models and the missing signals are the constraint.
5. **What would settle it** is cheap to state and has not been run: a head distilled from the decision model, judged on whole held-out task families against that model and against the rules on cost per verified success, in shadow on real use. If that first head cannot win, the central claim fails at its first test (`TRAINING_AND_EVALUATION.md` §8).

## 2. What is demonstrated, simulated, assumed, unknown

| Claim | Status | Evidence |
|---|---|---|
| A tiny MLP can choose the next step from vitals better than rules | **S** | unified network, `research/ulp-baseline-2/` |
| It transfers to unseen *types* of task | **U** | held-out families only for reuse; the step network was tried only on noisier or longer variants |
| One network for many decision kinds beats separate ones | **U** | experiment 1 not run; the unified net lost a whole domain (queue and bell) |
| A tiny network can replace the safety gate | **not shown** | 0 of 14 proofs complete in `ulp-baseline-2`; vacuous-gate lesson |
| A small network picks reuse well across task families | **S, narrow** | beat a hand rule by ~3%; failed a first held-out test; needed a second changing tool in training; thin at higher wrong-reuse prices |
| A network can learn a safety kernel | **S, negative** | 2.41 wanted violations per task on a tool kind it never trained on; the code veto stays |
| The harness can run an active network-controlled step | **D (mock)** | switches off by default; end-to-end tests with mock models (`tests/unit/reuse-harness.test.js`) |
| Any of this helps real users | **U** | no real notes beyond mock runs |
| An open tool set can be scored by one function | **U** | experiment 2 not run |
| Offline operation without any API | **U** | not attempted |
| The scoring exploits found in simulation (cheap oracle "ask", flag decoupling, cutting healthy runs short) will recur | **T, strong prior** | `EXPLOITS.md`, reuse "ask" collapse |

## 3. Alternatives from the literature: what to borrow, improve, combine, reject

Verified references are marked in `RESEARCH_REFERENCES.md`. The point is what Zod does with each.

| Idea | What it offers | Zod decision |
|---|---|---|
| **ReAct**, model-driven action loops (Yao et al. 2022) | interleaved reasoning and acting; recovery by reasoning; interpretable traces | **Reject as the controller** (it makes a language model own the loop, the thing to move away from); **keep as a baseline and as the content producer's mode**, and keep its trace idea (each decision row says why). |
| **Hierarchical RL, options, temporal abstraction** (Sutton, Precup, Singh 1999; Option-Critic) | an option = initiation set, policy, termination; fewer decisions per run | **Borrow** as the core structure: routines ("wait out a limit", "run the plan's parts", "retry this tool") become named options chosen by a top head. Defer *learning* the options (option-critic) until there is data; hand-define them first. |
| **Behaviour trees** | readable, verifiable skeletons; composable | **Combine**: use a tree for the skeleton of fixed protocol (event handling, enforcement) and learned heads at the condition and selector nodes. Reject a fully hand-written tree as the controller (that is today's harness). |
| **Blackboard / event-driven architecture** | shared state, specialists react to events | **Borrow** the shape of the loop (`MODEL_CONTROL_ARCHITECTURE.md` §4) and the typed state store as the blackboard. |
| **POMDPs, belief states, recurrent policies** | the right formalism: the harness never sees the true situation | **Borrow the formalism** now (explicit summary features as a hand-built belief); **recurrent policies later**, only where an explicit feature fails, because they are harder to verify. |
| **World models / predictive models** (Dreamer, MuZero) | plan by imagining outcomes | **Improve in miniature**: predict *tool outcomes and latencies* (reuse is the special case "the new result equals the old"). Reject learned full-environment simulators: no data, no benefit at this scale. |
| **Model predictive control** | re-plan every step over a short horizon with a model | **Borrow** as a pattern for waits and delegation once outcome predictors exist; today the horizon is one decision. |
| **Active inference** (Friston) | one objective for acting and information-seeking | **Borrow one idea**: value of information as the reason to observe or ask. Reject adopting the framework wholesale (no practical tooling at this size, and its expected-free-energy objective needs a generative model nobody has). |
| **Tiny RL policies, reflex-like control** | microsecond decisions, no model | **Keep and extend**: the offline reflexes and heartbeat already exist as simulation (`micro/nervous.js`, `reflexes.js`). They are the "alive without configuration" layer. |
| **Learned OS controllers / agent-computer interfaces** (SWE-agent) | the interface design matters as much as the model; commands built for the agent | **Borrow** the lesson: define the operation vocabulary and observation formats for the controller, not for a person. |
| **Model-based tool selection** (MemTool, Gorilla/ToolLLM-style retrieval) | keep tools out of context until needed; retrieve by description | **Borrow** retrieval-then-score; note MemTool's finding that medium-sized models are poor at *autonomous* tool removal (0 to 60%), a negative result for "let the small model manage everything"; keep a workflow/code-managed mode as the fallback. |
| **Persistent state and memory for agents** (SciBORG, finite-state memory) | explicit state machines improve continuity | **Borrow** the typed state store and explicit task state. Note the evidence is from a laboratory-automation framework, not a general harness. |
| **Agent-harness design surveys** (Architectural Design Decisions in AI Agent Harnesses, 70 projects) | design choices cluster into bundles; no single best pattern | **Use as the checklist**: subagent architecture, context management, tool systems, safety; shows Zod's choices are within the normal range and that none is proven optimal. |
| **Runtime enforcement and verified planning** (ActPlane, Soteria, AgentSpec) | independent enforcement; verified plans | **Borrow wholesale for the authority layer** (§9 of the architecture). Their limits (LLM-assisted specifications, trusted tool contracts) are inherited. |
| **Self-modifying, self-improving agents** (Voyager's skill library, Reflexion) | accumulate reusable skills and lessons | **Borrow the skill library** (Zod already has skills, agents and routines as files). **Reject self-modification of weights, enforcement or tests**; adapt only calibration and per-person priors, offline, with review. |

## 4. The control surface, summarised (details in the audit)

Of 24 responsibilities, 7 are choices among named options already (loop step, planning parts, tool selection, sequencing, completion, asking, delegation); 3 are bounded numbers (timeouts, waits, how much to keep); 4 are content (arguments, summaries, note text, answers); 1 is the permission system, which must never be the model's; and 3 do not exist yet and are prerequisites (a state store, a learning loop from use, completion evidence).

## 5. Autonomous operation without predefined workflows

What the brief wants ("alive and responsive without configuring agents, skills, workflows or APIs") decomposes into properties and what each needs:

| Property | Minimum representation | Exists |
|---|---|---|
| Operational reflexes (notice trouble, back off, wake) | a few dozen operational numbers and a heartbeat | simulated (`nervous.js`, `pulse.js`, `session.js`); not on real data |
| Situation awareness | typed state: task, facts with freshness epochs, budget, capabilities | **missing** (no state layer) |
| Adaptive behaviour | per-task evidence of what worked (outcomes logged against decisions) | **missing** (no outcome logging) |
| Autonomous recovery | a recovery option set + a watchdog in code | rules exist (retry, 429 wait-out, stuck rule); learned choice is a head |
| Dynamic capability selection | scoring over tools and producers by properties | **U** (experiment 2) |
| Context-sensitive decisions | the same state features at every decision point | partial (`policy-state.js`) |
| Operational continuity | the typed task record and persistent notes across runs | notes and journal exist; no task record |
| Goal-directed behaviour | objective + checkable evidence of completion | **the key gap**; only planned runs have a signal |

**Representation is not only natural language, but it needs language at the edges:** the person's request, tool descriptions and results are text; the controller reads them through a frozen encoder or the decision model once, and acts on structure afterwards (`JEV_UNIVERSAL_CONTROLLER.md` §6). "Without configuring APIs" is feasible only to the extent a local content producer is acceptable: control can run offline; writing offline is limited by the small model that writes.

## 6. The LLM's new role

An LLM (and the decision model) becomes a **capability the controller can consult**, with a cost and a latency in the state, available or not. The controller learns, in order of cost, the cascade: act alone → ask the decision model → consult a local small LM → consult the large remote LM → ask the person. Today the cascade exists in code (`defer` → `lookAgain` → `consultStep`). With no API the last two steps vanish from the candidate set and the harness degrades to asking the person, not to failing. A real offline demonstration does not exist and is the first test of this claim after the first head.

## 7. Bottlenecks for CPU-only, local inference

- Controller: about 1.4 thousand multiply-adds per decision in the current network (arithmetic, not a timing); 100× larger is still sub-millisecond in compiled code. Not a bottleneck.
- Text encoder (tens of millions of parameters): per task and per tool description, cacheable; tens of milliseconds on a laptop CPU in typical published figures (**not measured here**).
- Local small LM for content: a few to tens of tokens per second on CPU for a 0.5 to 1.5 B model in typical figures (**not measured here**), slower in a browser. This bounds offline *writing*.
- Observed in the one real run that started this work: 86 of 97 seconds were three chat-model requests, 17 to 30 s each drafting arguments. The saving available to a controller is mostly in **not asking the large model** and in **handing argument-drafting to a cheaper producer**, which is why reuse and delegation are the first decisions studied.

## 8. Risks specific to a model-controlled harness

1. **Specification gaming multiplies with the number of scored decisions** (three exploits and a vacuous gate already, `EXPLOITS.md`).
2. **Goal misgeneralisation**: a controller that works on training families and pursues a proxy elsewhere (the `outside` input; Langosco et al.).
3. **Silent bypass of enforcement** through allowed operations composing into a forbidden effect; defended by authority checks at execution time and adversarial evaluation (`MODEL_CONTROL_ARCHITECTURE.md` §9).
4. **Interference** between heads sharing weights (the queue-and-bell regression).
5. **Injection through results**: results are data, not instructions; a learned controller reading result-derived features is attackable by crafted results, so inputs from outside content must be treated as adversarial.
6. **Evaluation theatre**: simulators written by the same authors. Mitigation is real shadow data before any claim.

## 9. What is theoretically possible, practically achievable, demonstrated, and new

| | Statement |
|---|---|
| Theoretically possible | A learned policy over a closed, typed operation set, with calibrated abstention and independent enforcement, controls every *decision* in the harness. Open-set tools are handled by candidate scoring. |
| Practically achievable (my judgement) | Per-kind heads for next-operation, reuse, delegation, waits and recovery, in shadow first, then individually switchable. A local controller that handles the common cases and escalates the rest, so the harness operates with the decision model and then the LLM as consulted capabilities. Offline operation with degraded writing. |
| Already demonstrated | Simulated wins on the step decision and on reuse; a mock end-to-end active path; the discipline (family splits, opposite obligations, ledger, sensitivity). |
| Not demonstrated | Anything in real use; open-set candidates; a data pipeline; a shared trunk across heads; recurrent state; an offline run; preference learning. |
| New research needed | (a) Completion evidence independent of the model; (b) outcome-labelled decision records and their privacy design; (c) candidate-scoring heads and a proof story for them; (d) reward from real preferences; (e) simulator realism measured against real traces; (f) delegation policies under real latency and price; (g) controlled comparison with a small-LM controller (architecture C). |

## 10. Verdict

The honest position is: **the tiny model can become the harness's controller, not its whole mind.** The path to that is data first (a typed state and outcome-labelled records), one head at a time, each judged on unseen task families against the decision model and the rules, behind switches and independent enforcement, with a stop rule if the first head fails. Nothing in the evidence so far justifies handing the harness to a network, and the one part that is closest to "ready" (reuse) is narrow, simulated, and thin at prices a person might actually choose.
