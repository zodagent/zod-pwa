# JEV as a universal controller: protocol and network investigation

Status of every claim: **D** demonstrated in this repository (with the evidence named), **S** only in simulation, **T** theoretical or from the literature, **U** unknown / untested. Nothing here was run against a real model or real users.

## 1. What `jev.decision.v1` already is (D, code)

`micro/decision.js` defines the envelope: a tiny network never knows what its answer means to the harness. It scores a fixed list of named **candidates**; the harness reads that as a choice, a ranking, a retry, a stop. The package manifest carries the capability, input schema, vocabulary, the candidates, `null_candidate` ("no intervention needed", a real answer, not a failure), `abstain_candidate` ("not sure, hand it on") and an isotonic **calibration** (margin to probability of being right, fitted on held-out episodes). `authorize()` is where the harness approves or rejects a recommendation. This is the right skeleton and it is already the three output types the brief names.

## 2. Can NULL / RANKING / CHOICE control the whole harness?

Formulate every operational decision as: state `h_t` (what the harness can observe), a candidate set `A_t` (named options available now), and scores `s_θ(h_t, a)`.

- **CHOICE**: `a* = argmax_a s(h_t, a)`, accepted if the calibrated confidence `c(m) ≥ τ`, where `m` is the margin between the best and second-best score; otherwise ABSTAIN.
- **RANKING**: the order of `A_t` by `s` (which tool first, which exchanges to keep, which parts run together). Listwise, not a series of independent choices.
- **NULL**: a candidate present in every set that means "do nothing / carry on". Needed so that "no intervention" is a first-class action, not a low score.

Mapping the audit's rows (see `EXISTING_HARNESS_AUDIT.md`):

| Responsibility | Output shape | Is the shape enough? |
|---|---|---|
| next operation, tool selection, retry vs switch, ask the person, finish | CHOICE (+ ABSTAIN to a bigger model) | yes |
| which context to keep, which tools to expose, which parts run together, which memory to read | RANKING (top-k cut by a threshold) | yes |
| do nothing / reuse / carry on | NULL | yes |
| waits, timeouts, how much to read or keep, heartbeat interval | **a scalar in a safe range** (already a third shape in `decision.js`; `micro/knobs.js`) | needs SCALAR |
| tool **arguments**, summaries, answers, memory-note text, UI text | none | **no**: these are content. The controller can only decide *that* content is needed and *who* produces it (an extractor, a copy mechanism, a small or large LM) |
| permissions, irreversible actions | none | **not the model's**; see `MODEL_CONTROL_ARCHITECTURE.md` |

**Finding:** the three shapes plus a bounded scalar and a typed hand-off ("this candidate needs `args` from producer P") cover every *control* responsibility in the audit. They do not cover *content*. A controller that selects and composes operations is feasible; one that also writes the words and arguments is not a tiny network.

## 3. Candidate-scoring versus fixed slots (the open architectural question)

Today's unified network (`micro/unified-infer.js`) has **fixed output slots**: 28 outputs, a block per decision kind (step: 8 actions; gate: 2), the kind as a one-hot input, 29 inputs, 24 hidden, 1,420 weights. That cannot represent "choose among 200 tools" because tools are not slots.

Alternative: a **shared scoring function** over (state, candidate) pairs:

```
s(h, a) = v^T · σ( W [ φ(h) ; ψ(a) ; φ(h) ⊙ ψ(a) ] + b ) + c
```

with `ψ(a)` a feature vector of the candidate (description embedding, risk class, cost class, "looks only", last-used age, last result freshness). One set of weights then scores any candidate set, including tools it never saw. This is the standard "action embedding" device in reinforcement learning with large or changing action sets (see Dulac-Arnold et al., 2015, in `RESEARCH_REFERENCES.md`) and the same idea as scoring in dense retrieval and learning to rank.

Status: **U**. The research programme lists it as experiment 2 ("a shared candidate-scoring function against fixed output slots", `research/PROGRAMME.md`) and it has not been run. The reuse decision (`micro/reuse-*.js`) is a fixed-slot network on a single kind, so it says nothing about this.

## 4. One universal network versus specialized tiny networks

What the evidence in this repository supports (all S):

- One 1,420-weight network with the decision kind as input beat today's hand rules overall in simulation (−3.505 against −4.399), but **lost on the queue and bell** (161 against 148, `QUEUE-BELL-AUDIT.md`) and its gate proofs were 0 of 14 complete. Sharing weights across kinds did not help every kind and was never compared with the same network *without* the kind input (experiment 1, not run).
- A separate 139-weight reuse network, trained alone, beat a hand rule narrowly on unseen task families after four rounds of repair (`REUSE.md`). Specialisation worked, at the cost of rounds of tuning per decision.

Design reasoning (T):

| | Universal | Specialized |
|---|---|---|
| for | shared features of state (progress, errors, latency, age) learned once; new kinds start from a good representation; one thing to ship, one thing to verify | each kind's loss and exploits are isolated; a failure in one cannot degrade another; each can be proven or retrained alone |
| against | **interference**: the queue-and-bell regression is an example; a single score hides a domain that got worse; capacity of 24 hidden units is small for many kinds | no transfer; many models to maintain; duplicated state mapping |
| mitigation | per-kind heads on a shared trunk; per-kind held-out reports; freeze trunk after pretraining | share the *state encoder* (`policy-state.js` mapping, one versioned feature set) and keep heads separate |

**Recommendation for the minimum viable system:** a shared, versioned **state encoder** (ordinary code, not learned at first) feeding **small per-kind heads** that all speak `jev.decision.v1`, with a candidate-scoring head for the open-set kinds (tools, context, memory). Only after per-kind heads each pass a held-out gate is it worth testing a shared trunk (experiment 1), because that is the only comparison that can show whether sharing helps.

## 5. Hierarchy, state and recurrence

- **Hierarchical (options).** An option is a temporally extended action with an initiation set, a policy and a termination condition (Sutton, Precup and Singh, 1999; verified). In Zod an option is already visible: "run the plan's parts", "wait out a rate limit", "retry this tool". A two-level controller picks an *option* (CHOICE over named routines) and lets the routine (ordinary code or a lower head) run until termination, which cuts both decisions per run and chat-model calls. This is the natural place for the "when is another model needed" decision (a delegate-to-LLM option).
- **Stateful versus stateless.** Every learned decision so far is stateless over a hand-built summary (`stepState`: errors in a row, repeats, age, slow-downs). That is a hand-made *belief state*. A recurrent policy (`net.js` already has `forwardRnn`, unused by the app) would learn its own summary but is harder to verify (interval-arithmetic proofs in `verify.js` are for the feed-forward case) and harder to debug. Order of work: (1) richer **explicit** summary features, versioned; (2) a recurrent cell only where an explicit feature cannot capture the dependency (for example, "what the person was waiting for").
- **Predictive models of outcomes.** A learned model of "what will this tool return, how long will it take, will it fail" lets a controller prefer cheap, informative actions (model-predictive control, T; world models such as Dreamer and MuZero, T). This is the principled form of the reuse decision: reuse is the case where the predicted new result equals the old one. Needs real traces (none exist).
- **"When is another model needed".** This is the abstain output made operational: ABSTAIN → consult the decision model; ABSTAIN with low confidence from that too → consult the chat model. The existing `defer` / `consultStep` path is already this cascade (code in `harness.js`).

## 6. Does it need natural-language reasoning at every step?

**No for operation; yes for meaning, and meaning can be amortised.**

- *Operational* decisions (retry, wait, reuse, order, ask, finish-because-evidence) depend on structured state, which a small network can read. The reuse experiment is an example of this class working in simulation.
- *Semantic* decisions (which tool matches this request; is this objective met by this result; what does the person mean) depend on the task's language. A tiny MLP over hand-made counters cannot read them.
- **Amortisation:** read the language once per task (or once per tool description) with a frozen small text encoder or with Jev/an LLM, produce a *structured task state* (objective embedding, a few typed constraints, a completion criterion as checkable evidence), and let the per-step controller run on that state without prose. The per-step cost then has no LM in it. Open: how much of "is it done" can be reduced to checkable evidence. Today it cannot outside planned runs (`OBSERVATION-AUDIT.md`), and that, not the network size, is what limits ending decisions.
- Minimum internal representation (hypothesis, **U**): (1) per-task: an objective embedding and a list of checks; (2) per-step: ≈30 to 60 versioned numeric features of operational state (recency, failures, latency, budget used, evidence flags); (3) per-candidate: a vector of tool/option properties; (4) the controller's own recent actions and their outcomes as a short window.

## 7. CPU cost (arithmetic, not measurement)

- The current network: 29×24 + 24×28 ≈ 1.4 thousand multiply-adds per decision. Even a 100× larger scorer (≈140 k) is far below a millisecond of CPU work in compiled code. **The controller is not the bottleneck; the language models are.** In the live run that started this work, 86 of 97 s went to three chat-model requests (the chat model drafting arguments, 17 to 30 s each).
- A frozen sentence encoder of about 20 to 100 million parameters costs tens of milliseconds per short text on a laptop CPU (typical published figures, **not measured here**). It is run once per task and per tool description (cacheable), not per step.
- A 0.5 to 1.5 B-parameter language model as the *content producer* on CPU is practical at only a few to tens of tokens a second (typical llama.cpp figures, **not measured here**); in-browser WebAssembly is slower. That, not the controller, bounds a fully offline harness: it can *operate* offline (control, tools, memory, scheduling) but its *writing* offline will be small-model quality.

## 8. The honest limits on "universal"

1. **Fixed vocabulary.** Open-set tools need the scoring formulation (§3), untested here.
2. **Observation.** The controller can only be as good as the state it sees; the largest known gap is completion evidence.
3. **Reward.** Every previous exploit (`EXPLOITS.md`) was a mispriced or decoupled score. A universal controller multiplies the number of scores and therefore the ways to exploit one.
4. **Distribution shift.** Everything learned so far is from simulators written by the same people who wrote the rules (see `TRAINING_AND_EVALUATION.md`).
