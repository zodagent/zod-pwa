# Re-audit of the first experiment (v1, "assisted")

Written before any blind code. v1 lives untouched in `research/strategic-controller/` and `src/client/runtime/micro/strategy/`; none of its numbers are used as evidence for the blind architecture.

## Where v1 gave the controller strategic information it would not have in the real harness

| where in v1 | what it was | why it is privileged |
|---|---|---|
| input `hint{0..2}` (`schema.js`, `sim.js` `slotView`) | the objective's **kind** (routine, semantic, ambiguous, delegable, impossible) as a number, noisy until examined, exact afterwards | classifying a task is exactly the judgement a decision model or an LLM supplies; the controller was handed it |
| input `known{0..2}`, operation `use_jev` | "the decision model has examined this objective": one call made the kind exact and raised clarity | JEV was a strategic resource **inside** the action space whose answer was the missing information |
| input `clarity{0..2}` | how well understood an objective is, which sets the hidden defect rate | a hidden quantity that only a judge could estimate, exposed as a number |
| operation `explore`, `memory` recall | raised clarity | the same hidden quantity, made actionable |
| rewards `abandonRight` / `abandonWrong`, `success` vs `unverified` vs `wrong` (`sim.js` `endObjective`) | computed from the hidden `kind` and the hidden `defect` at the moment of the order | reward by simulator truth; the real harness can only see a completion, and learns a defect later (or never) |
| hand-written competitors and the **teacher** (`policies.js`, `competitors.js`, `learn.js` `imitate`) | every one reads `hint` and `known` (`kindOf(x.hint)`, "abandon the impossible once examined") | the imitation and hybrid runs learned from a teacher that used the privileged input; the evolved champion had the same input |
| `use_llm` as "strong, costly resource" | success by kind | acceptable as a *worker whose outcome is observed*; wrong as an intelligence the strategy depends on. Kept in v2 only as a machine with a price, a latency and an unknown reliability |
| price of the large model | not an input (`G29`, `H10` showed the champion could not react) | an observable resource left out |

What v1 did **not** do wrong: the champion was trained from random weights by evolution (no teacher); no real model was ever called; the contract, seeding and logging were sound. What it shows is "a small network can play a game in which the answer to *what kind of task is this* is given", which is not the blind hypothesis.

## Component classification

| component | class | note |
|---|---|---|
| `micro/rng.js`, `micro/net.js` (`forwardRnn`), `micro/rnn-grad.js`, `micro/train.js` (evolution strategy) | **reusable without modification** | domain-free |
| `bench.js` statistics (`stats`, `pairedReport`, `bootstrap`, `quantile`) | reusable without modification | |
| `buildScripts/strategy/lib.mjs` (JSONL logs, hashes, revision, gz logs), the frozen-copy parallel driver pattern, `audit.mjs` | reusable without modification / after parameterising paths | |
| `contract.js` (invariants, postconditions, `checkedStep`, `fingerprint`) | reusable **after modification**: the pattern and `fingerprint` stay, the checks are rewritten for the new world | |
| seed splits (`seed mod 3`, the generator refuses a mismatched seed), seed ledger, pre-registration and one-shot final lock, gates/report/docs generators | reusable after modification | |
| the v1 simulator's ideas: asynchronous delegation, outages, drain, bounded slots | reusable as ideas; the code is rewritten | |
| `shadow.js`, `policy-host.js` hook | reusable after modification: the tap, the numbers-only records and the "measured / derived / missing" labelling stay; the observation builder is replaced | |
| the 40-input `schema.js`, `sim.js` (kind table, clarity-defect rule, `use_jev`, `explore`), `policies.js`, `competitors.js`, `learn.js` imitation, `pack.js` champion, v1 reward components | **architecturally incompatible** | they encode the privileged information above |
| blind protocol, blind world with hidden state and delayed consequences, machines (models, context, skills, agents, sub-tasks, routines, memory, approvals), fault injection, the long-running stress lab, blind competitors, production binding and differential tests | **new implementation** | |

Nothing is deleted. v1's champion and all 54 candidates stay available as the "assisted" comparison, and are not used to teach or to judge the blind controller.
