# Existing harness audit: every responsibility, who decides it today, and how a model could control it

Method: read the source (`src/client/runtime/browser-hub/`, `src/client/runtime/micro/`, `src/shared/`), the research record (`research/`), and the tests. Nothing here was run against a live model. File references are to this repository at the time of writing. "Jev" in this repository is the external typed-answer decision model (`typesafe/jev-1.16` through OpenRouter, `provider.js`), reached at `POST {base}/decisions`; the micro network family under `micro/` is the local simulation work.

## 0. Two corrections to the premise, found in the code

1. **The LLM already does not own the loop in the decided mode.** `harness.js` runs the cycle (budget, compaction, decision, one more look, the policy host, then plan / consult / call / answer). In each cycle the decision model (Jev) picks the next step among the shortlisted tools plus `answer`, `finish`, `ask`, `plan` (`decide.js` `questionsFor`, `CONTROL`, `PLAN_CHOICE`) and judges `done`, `needs_person`, `stuck`, `more_to_do`. The chat model only writes words and the tool arguments the decision model could not read off the request (`callsOf`, `writeArgs`, `endWith`). What stays chat-led is the fallback path (`fallback` / `EMERGENCY` in `harness.js`) and runs with no decision model. So "move control from the LLM to a small model" is, for Zod, mostly **move control from a remote, large typed-answer model to a local tiny one, and extend it to responsibilities nobody models yet**. That is a different project from "replace an LLM-owned loop".
2. **"ICM" is not defined anywhere in the repository.** `icm` appears only as a counter inside the offline session simulator (`micro/session.js`, `micro/signals.js`). I treat "ICM" below as the persistent state and memory layer the brief describes (it is what a model-controlled harness would read and write), and I mark every place where that layer does not exist today.

## 1. The cycle as it runs today

`converseDecided` (harness.js) builds a `run` (objective, conversation, history from the journal of earlier turns, budget, mode) and loops `cycle(run, step)`:

1. `run.budget.over(...)` ends the run at 300 s, 80 model calls or 40 steps (`budget.js`, settings `runSeconds`, `runModelCalls`, `runSteps`). Code.
2. `st.compact(messages)` summarises the context when it passes about 70% of the window (`compress.js`). The chat model writes the summary; the decision model (`relevance`) picks which earlier exchanges matter.
3. `decideStep` asks the decision model one request with typed questions (two attempts before the emergency path). `lookAgain` re-asks over its three best candidates if it deferred.
4. `plans.policy.cycle(...)` is the policy host (`policy-host.js`): the unified network's shadow, and, when `modelInCharge` is on, the takeover for `defer` and (with `modelCanEnd`) `finish`/`stop`. Then the reuse decision (`modelCanReuse`).
5. The decision becomes: `plan` (split the job), `defer` (consult the chat model for one step), `call` (arguments, gate, run), or an end (`answer`, `ask`, `finish`).
6. The stuck rule (the same step four times) ends the loop with an answer (`policy.decide('stuck')`, `harness.js`).

## 2. The responsibilities

Legend. **Who decides today:** C code rule, D decision model (Jev), L chat LLM, P person. **Class for a model-controlled design:** *candidate* (a choice among named alternatives: learnable as a scorer), *signal* (a number the model reads or writes inside a safe range), *content* (needs a generator, not a classifier), *enforcement* (never the model's to decide), *plain* (stays an ordinary program).

| # | Responsibility | Where | Who decides today | Class |
|---|---|---|---|---|
| 1 | Main execution loop | `harness.js` `converseDecided`, `cycle` | C owns the loop; D picks each step | candidate (next operation); loop skeleton plain |
| 2 | Planning, replanning | `plans.js`, `jev-plan.js`, `splitAndRun`, `recover` | D yes/no questions per tool (`planByJev`, threshold 0.6), L writes a plan when D cannot; C schedules | candidate (which parts) + content (task wording) |
| 3 | Task decomposition and dependencies | `parts.js`, `planner.js` `schedule` | D `add_dependency` questions; C runs waves of up to 3 | candidate; scheduler plain |
| 4 | Tool discovery and selection | `decide.js` `shortlist`, `searchTools`, `tool-sets.js` | C ranks 24 by fuzzy match; D chooses among them | candidate (scorer over tool embeddings) |
| 5 | Tool invocation and sequencing | `callStep`, `callsOf`, `runCalls` | D chooses the tool and may add `also` read-only tools; C runs them side by side | candidate; execution plain |
| 6 | Arguments of a call | `decide.js` `extractArgs`, `harness.js` `writeArgs` | D reads plain values; L writes the rest | content (a classifier cannot write them) |
| 7 | Browser and computer use | daemon tools `browser_*` (`agent-tools.js`, `daemon.js`; the extension is a separate repo) | as 4 to 6 | candidate for which action; content for selectors and text |
| 8 | Terminal and shell | daemon `shell_*` | as above; `riskOf`, `ruleFlag` gate it | candidate; enforcement outside |
| 9 | File operations | daemon `fs_*`; workspace files in IndexedDB (`store.js`, one files API) | as above | candidate; enforcement outside |
| 10 | Persistent state ("ICM") | files in `store.js`, `journalOf` (earlier turns of the chat), chats, notes; **no single state object exists** | C | plain today; the layer a controller would read and write |
| 11 | Context construction and compression | `compress.js`, `conversationOf`, `withEvidence`, decision-model `relevance` | C threshold (70%); L summarises; D selects exchanges | signal (when, how much) + candidate (what to keep); summary is content |
| 12 | Memory creation, retrieval, update | `zod-tools.js` `memory_remember/recall/forget`; D question `memory` (0.6) recalls at the start | D decides recall; L or the tool call decides what to write | candidate (whether to recall or save); note text is content |
| 13 | Result evaluation | D `done` (0.5), `stuck` (0.7), plan `uncovered` | D | candidate / calibrated signal |
| 14 | Result reuse | nothing before this session; now `micro/reuse-*.js`, `policy-host.js` (`modelCanReuse`) | the reuse network, off by default | candidate |
| 15 | Retry and failure recovery | `requester.js` (429/503 wait-out, 90 s down time, fallback model), `decideStep` (2 attempts), `recover` in plans, stuck rule, `EMERGENCY` | C rules; D picks the retry step like any step | signal (waits) + candidate (retry vs switch) |
| 16 | Model selection and delegation | `provider.js` (fallback model), `agents.js` (roles with tool lists), `consultStep` (defer to the chat model, at most `MAX_CONSULTS`) | C routes; D `defer` decides when the chat model is consulted | candidate (which model, whether at all) |
| 17 | Scheduling and waiting | `routines.js` (the daemon keeps the schedule), `clock.js` | C; the person writes routines | candidate (when to wake) for the offline reflexes; routines stay plain programs |
| 18 | Timeouts and resource limits | `budget.js`, `requester.js` (45 s first byte), `LIMITS` in `planner.js` | C constants | signal inside a hard range (`micro/knobs.js`) |
| 19 | Progress monitoring | `traces.js` (numbers-only notes), `status.js`, the decision rows in the chat | C | plain; this is the observation channel |
| 20 | Completion detection | D `done`/`finish`; budget; stuck; policy-host takeover (opt-in) | D, then C | candidate; **the largest unsolved observation problem** (see `research/OBSERVATION-AUDIT.md`: no completion evidence outside planned runs) |
| 21 | Asking the user | D `ask` (0.8) and `needs_person` | D | candidate |
| 22 | Self-observation and correction | `policy-host.js` notes, `zod_status`; nothing corrects itself | none | candidate (needs outcome labels) |
| 23 | Learning from history | `plans.js` saved plans reused at 80% similarity (`planReuse` rule); traces are numbers only; **nothing trains on use** | C | learning loop does not exist |
| 24 | Permissions and approvals | `chat.js` `permissionFor`, `agent-tools.js` `riskOf`, `decide.js` `gate`/`judgeGate`/`ruleFlag`, `self.js` `loosens` (a model-driven settings change may not loosen a protection) | C rules; D allow-or-ask gate; P approves | **enforcement; never the model's** |

## 3. What this audit says about a model-controlled harness

- **Control already exists as "choose among named candidates".** Rows 1, 2, 4, 5, 13, 16 and 21 are decisions over a closed list, which is exactly what a scorer does. They are the cheap part.
- **Content is the hard boundary.** Rows 6, 7 (selectors), 11 (summaries) and 12 (note text) are open-ended text. A small classifier cannot write them. A controller can only decide *that* they are needed and *who* produces them (an extractor, a copy mechanism, a small or large LM).
- **The state layer is missing.** Row 10: there is no single state a controller could observe and update. Today the state is spread over message history, journal gists (`"name args -> ok: result"`, arguments clipped to 80 and results to 100 characters), settings, files and counters. Every learned decision so far reads a hand-mapped slice of it (`policy-state.js`), and every research result is limited by that mapping.
- **Learning from use does not exist** (row 23): the traces are numbers only (by design, privacy), with no candidates, no chosen-action probabilities and no outcomes. A controller cannot be trained from them as they are.
- **Enforcement is already separate** (row 24) and should stay so. It is deterministic enforcement beside non-deterministic orchestration, which is the distinction the brief asks to keep.

## 4. Where the small network already acts, shadows, or is absent (evidence class)

| Decision | State | Evidence |
|---|---|---|
| reuse an earlier result | acts behind `modelInCharge` + `modelCanReuse` (off) | simulation, mock-model harness tests; `research/REUSE.md` |
| hand a step to the chat model | acts behind `modelInCharge` (off) | simulation; one real browser run with a mock model |
| end a run | acts behind `modelCanEnd` (off) | an exploit in simulation; no real completion signal |
| next step | shadow only | numbers-only notes |
| gate | not connected | proofs not complete (0 of 14 in `ulp-baseline-2`; later provability work under review) |
| queue and bell, numbers, heartbeat, reflexes | not connected | queue and bell worse than rules; the rest simulation only |

## 5. Observations about reliability of this audit

- It is a reading of code, not of behaviour. I did not instrument a real run.
- Thresholds quoted (0.8, 0.7, 0.5, 0.6) are the constants in `decide.js` `T`; they are tuned by hand, not measured.
- The decision model's behaviour (Jev) is known here only through its API shape and the tests' mocks. Its real accuracy on these questions is not measured in this repository.
