# Model-controlled harness: proposed architecture

This is a design, not an implementation. Evidence labels: **D** demonstrated here, **S** simulation only, **T** theory or literature, **U** untested. The recommendation at the end is the smallest architecture that tests the central claim; it is not a claim that the larger vision works.

## 1. Principle: the model decides, the body executes, the boundary enforces

```
                    ┌────────────────────────────────────────────────────┐
  events ─────────► │  STATE  (typed records: task, facts, notes, budget) │ ◄──── observations
 (message, result, │            written only by the harness, never by     │
  timer, error)    │            the model's say-so                        │
                    └───────────────┬────────────────────────────────────┘
                                    │ features φ(state), candidates A
                                    ▼
                    ┌────────────────────────────┐
                    │  CONTROLLER (learned heads) │  CHOICE / RANKING / NULL / SCALAR / ABSTAIN
                    └───────────────┬────────────┘
                                    │ INTENT (typed envelope; recommends, orders nothing)
                                    ▼
                    ┌────────────────────────────┐
                    │  AUTHORITY (ordinary code)  │  permissions · risk gate · budgets ·
                    │  independent of the model   │  irreversible-action rule · approvals
                    └───────────────┬────────────┘
                                    │ authorised action only
                                    ▼
          EXECUTOR: tools, daemon, browser, files, memory, model producers (LLM = a tool)
```

Decision authority (what it wants), execution authority (what code is allowed to run), permission enforcement, resource boundaries and human authorisation are five different things; only the first belongs to the model. "Deterministic enforcement" does not mean "deterministic orchestration": the order and choice of operations is learned and non-deterministic, while what an operation may *do* is checked by code that reads the action, not the model's description of it.

## 2. The controller's operation vocabulary

The model selects and composes from a closed, versioned set of **operations**. Each has a typed envelope `{op, target, source_of_args, wait?, why_numbers}` and a cost/risk class that the authority reads.

| op | meaning | producer of content |
|---|---|---|
| `observe(x)` | read a state record or run a looking-only tool | none |
| `call(tool)` | invoke a tool; `source_of_args` ∈ {read-off, extractor, small LM, large LM, reused} | per `source_of_args` |
| `reuse(fact)` | answer from a stored fact instead of calling | none |
| `read_mem(id)` / `write_mem(item)` | memory access | note text: a producer |
| `plan(split)` / `join` | decompose / merge | part wording: a producer |
| `consult(model)` | call a model as a capability (decision model, local small LM, large LM) | that model |
| `ask_person` | stop and ask | question wording: a producer |
| `wait(until)` | sleep until an event or a time (the SCALAR output) | none |
| `retry` / `switch` / `escalate` | recovery moves | none |
| `summarise(span)` | compress context | a producer |
| `finish` | declare done, with a pointer to the evidence | answer wording: a producer |
| `null` / `abstain` | carry on / hand the choice to a bigger model | none |

The LLM appears **only as a producer** that the controller can consult. The harness keeps running with no API: `consult(large LM)` is simply unavailable and the controller learns, or is told by the state, that it is not an option (the candidate set shrinks).

## 3. State (what "ICM" must be for this to work)

There is no such layer in the repository today (`EXISTING_HARNESS_AUDIT.md` §0 and row 10). The controller needs one **typed state store**, versioned like the vital mappings in `policy-state.js`, with these record types:

- **Task**: objective text, a frozen-encoder embedding, a list of **checks** (each a statement that must be evidenced), per-check evidence status (the missing completion signal today).
- **Fact**: `{id, tool, args_hash, result_ref, ok, t, size, class}` plus **epoch counters**: the number of state-changing operations per resource class since this fact was made (a file write bumps `files`, a message send bumps `chat`). Freshness for reuse is read from the epochs and the tool's observed volatility, which is exactly what the reuse network inferred from `writesSince` and `earlierDiffs`, now first-class instead of reconstructed from clipped history lines.
- **Note** (long-term memory): `{id, text_ref, source_fact, t, last_used, value_estimate}`.
- **Budget**: time, model calls, steps, money; hard ceilings in code.
- **Capabilities**: which tools, producers and approvals are available right now (this is what changes the candidate set with and without a network).
- **Window**: the controller's own last N operations and their outcomes (the short-term state; recurrent memory is an option, see `JEV_UNIVERSAL_CONTROLLER.md` §5).

The store is written by the harness from events; the model's output never writes it directly except through an `op` that the authority passed.

## 4. The loop

Event-driven (a blackboard, T), not a polling loop:

```
on event e:                       # user message, tool result, timer, error, budget tick
   state ← update(state, e)       # ordinary code
   repeat:
       A ← candidates(state)      # ordinary code: what is available and allowed right now
       intent ← controller(state, A)       # learned: choose / rank / scalar / abstain
       if intent is null or wait: break
       result ← executor(authority(intent))    # ordinary code, independent of the model
       state ← update(state, result)
```

It reduces to the conceptual OBSERVE → INTERPRET → SELECT → ACT → OBSERVE RESULT → UPDATE → SELECT, but with three differences: (1) the controller runs **per event**, so "wait" and "wake" are decisions, not sleeps in code; (2) selection includes producers, so "which model" is the same kind of choice as "which tool"; (3) the loop terminates by an authority-checked `finish` or `wait` or a hard budget, never by the model editing its own limits.

## 5. Which parts are learned and which stay programs

| Learned (heads speaking `jev.decision.v1`) | Ordinary code, deliberately |
|---|---|
| next operation (CHOICE over `A`) | state store and its update rules |
| tool / context / memory ranking (RANKING) | candidate generation and availability |
| reuse vs run vs ask (CHOICE) | authority: permissions, gate rules, approvals, budgets, irreversible-action rule |
| waits, timeouts, how much to read or keep (SCALAR in a range) | executors (tools, daemon, browser) and their sandboxes |
| delegation: which producer, or none (CHOICE) | logging, tracing, replay, calibration fitting |
| completion: ready to finish? (calibrated signal from evidence) | the interval-arithmetic checker (`verify.js`) and tests |
| recovery: retry / switch / escalate | content generation (extractor, LM) |

Rule used for the split: **learn what is a choice among named options whose outcome can be scored; keep as code what must be guaranteed or what is content.**

## 6. Three fundamentally different architectures, compared

| | A. Candidate-scoring controller on a programmed skeleton | B. End-to-end recurrent latent policy | C. Small LM as the controller (constrained decoding) |
|---|---|---|---|
| idea | typed state → per-kind scoring heads → intent → authority (this document) | one recurrent network maps an event stream to operations, trained by imitation then RL; state is learned | a 0.3 to 1.5 B LM reads a text rendering of state and emits an intent in a grammar (local ReAct) |
| control coverage | all choices; content via producers | all choices; content via producers | all choices **and** some content |
| data need | moderate (per head, distilled from Jev and rules at first) | large (long-horizon sequences) | small to start (prompting), large to fine-tune |
| CPU/offline | microseconds to ms | microseconds to ms | seconds per step; poor in a browser |
| verifiability | high: heads provable with `verify.js`, authority independent | low: recurrent state, no proofs | low: free-form generation constrained only by grammar |
| failure modes | brittle to mis-specified state; reward exploits | compounding error, hidden shortcuts, forgetting | slow, drifts, injectable through text in results |
| fit with Zod | direct (policy host and notes exist) | needs the data engine first | contradicts "a tiny model, not an LM, is the controller" |
| literature | options (T), behaviour trees (T), blackboard (T) | POMDP policies, Dreamer/MuZero-style world models (T) | ReAct, SWE-agent (T, verified) |

**Why A is the recommendation:** only A can be built from what exists, evaluated with the existing discipline (held-out families, opposite proof obligations, ledger), and made safe by independent code. B is the research bet to try on *top of* A once there is real trace data. C is a legitimate baseline to include in every comparison (a small LM with a grammar is the obvious competitor to a tiny scorer) and the likely producer for content.

## 7. Failure handling

- **Abstain cascade:** controller ABSTAIN → decision model (existing `defer`/`lookAgain`) → large LM (`consultStep`), capped (`MAX_CONSULTS`). Offline: the cascade ends at "ask the person".
- **Watchdogs** (code): a run with no state change for N events, a repeated intent, or a budget fraction used without evidence progress triggers a forced `ask_person` or `finish(partial)`. They exist today as the stuck rule (four repeats) and the budget; they stay code so a learned head cannot disable them.
- **Circuit breakers** (code): a producer that failed twice is not offered for 90 s (`requester.js` already does this for the chat model).
- **Rollback:** reversible operations are preferred by the authority's candidate filter; irreversible ones need approval.

## 8. Observability and evaluation hooks

Every controller decision writes a **decision record** (v2 of the notes): the state features, the candidate set with scores, the chosen op, the margin and calibrated confidence, the propensity under the logging policy (needed for off-policy evaluation), the authority's verdict, and the **outcome** when it arrives (success of the next step, same-result check, evidence gained). Numbers and ids only, never content (the privacy rule of `traces.js`). `TRAINING_AND_EVALUATION.md` says how these records train and test heads.

## 9. Safety and authority

What the model **may** decide: any operation in §2 that the authority lets through; the order and timing of operations; which producer to consult; when to stop or ask.

What the model **may not** do, enforced in code outside it, by property tests that hold for arbitrary weights (the pattern of `tests/unit/reuse.test.js`'s kernel test):
1. Run a changing or irreversible operation without the gate and, where required, approval (`chat.js` `permissionFor`, `riskOf`, `decide.js` `gate`/`ruleFlag`).
2. Loosen a protection or widen a budget ceiling (`self.js` `loosens` for settings; hard ceilings in `budget.js`).
3. Modify the authority, the executor, the tests, its own weights or its logging.
4. Execute: it emits an intent; only the executor runs anything, and the authority reads the *action* (tool, resolved arguments), not the model's description.
5. Act on instructions found in tool results: results are data (`DATA` guard in `decide.js`); the injection question exists today.

Where stronger isolation is available, borrow it rather than rebuild it: **ActPlane** (arXiv 2606.25189) compiles information-flow policies into eBPF programs loaded by a privileged process before the agent starts and enforces them over the agent's whole process tree, including subprocesses and shell wrappers; **Soteria** (arXiv 2611.17880) verifies a plan against temporal, relational and value-flow specifications before any tool runs and monitors at runtime; **AgentSpec** (arXiv 2503.18666) gives a rule language for runtime enforcement. For Zod the daemon is the natural place for OS-level enforcement; the browser app's boundary is the approvals and the daemon's scopes. Soteria's stated limits (specifications produced by LLM-assisted formalisation then manual validation; the assumption that tool contracts are accurate) apply to any such design and are not solved here.

**Silent bypass** is the failure to design against: the model learning, through its training signal, to cause actions the authority cannot see (for example by composing allowed operations into a forbidden effect). Mitigations: authority checks effects at execution time not intent time; the training reward must charge for authority refusals and for asks; every proof obligation has its opposite (`SCORING-LEDGER.md` rule 6, the vacuous-gate lesson); evaluate with an adversary that perturbs the controller's inputs.

## 10. Minimum viable architecture (what to build first, and why it is small)

1. **No change to the live loop.** Add the typed state store and decision records (v2) next to the existing notes. This is the data engine; without it nothing else can be trained or evaluated on real behaviour.
2. **One head, one decision, distilled from the current decision model**: next operation as a candidate-scoring head, run in shadow, judged on held-out task families against Jev and against today's rules, including cost per success.
3. Promote a head only when it beats its baseline on whole unseen families **and** passes its authority property tests; otherwise it stays shadow.
4. Add heads one at a time in the order of `MIGRATION_ROADMAP.md`.

If step 2 cannot beat the decision model's choices on held-out families, the central claim fails at its first test, and that is the result to report.
