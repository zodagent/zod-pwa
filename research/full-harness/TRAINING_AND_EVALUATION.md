# Training a tiny controller for the whole harness: methods, benchmarks, and how not to fool ourselves

Evidence labels: **D** demonstrated in this repository, **S** simulation, **T** literature, **U** untested. Citations are in `RESEARCH_REFERENCES.md`; items marked "not re-verified" there were cited from memory.

## 1. What the record already teaches (D/S)

From `research/`: (a) a first network's gate looked excellent and was vacuous (it asked about everything, cost exactly 120); (b) three scoring exploits (dropping messages, "mark all read", cutting healthy runs short) came from a price below the proxy it reduced, or a flag decoupled from what it stood for; (c) one network beat the rules overall while losing a whole domain (queue and bell); (d) random new episodes never found what whole held-out families found: the reuse network won on training families and failed on an unseen always-changing tool (487.5 against 236.0), then needed training changes and a fresh test before passing (`REUSE.md`); (e) a learned veto did not generalise to a tool kind it never trained on (2.41 wanted violations per task) until a second changing tool was in training, and the code veto stayed regardless. Every method below is chosen to prevent one of these.

## 2. Data: what exists and what must be built

| Source | Exists? | Use |
|---|---|---|
| Simulators (`micro/world.js`, `gate.js`, `mechanism.js`, `knobs.js`, `session.js`, `pulse.js`, `reuse-world.js`) | yes (S) | pretraining, ablations, adversarial tests; written by us, so they share our blind spots |
| Real decision notes (`traces.js`) | numbers only, a handful from mock runs | reality check only; **no candidates, propensities or outcomes** |
| Decision-model (Jev) answers per cycle | produced live, not stored as labels | the **teacher** for behaviour cloning |
| Rule decisions (`stuck`, `planReuse`, thresholds `T`) | in code | secondary teacher; baselines |
| Person's approvals/denials, edits, stops | not recorded as training signal | the preference signal that matters most |

The first deliverable of any training programme is the **decision record v2** (`MODEL_CONTROL_ARCHITECTURE.md` §8): state features, the candidate set and scores, the chosen op and its propensity, the authority's verdict, and the delayed outcome. Without propensities (the probability the logging policy assigned to what it did) logged decisions cannot be used for counterfactual evaluation.

## 3. Methods and where each is used

**Behaviour cloning from the teacher (T, with a known failure).** Fit the head to the decision model's choices. Pure cloning compounds errors because the learner visits states the teacher never showed it; **DAgger** (Ross, Gordon, Bagnell 2011, verified) fixes this by running the learner (in shadow) and asking the teacher to label the states the *learner* reaches, aggregating the data. In Zod this is natural: the shadow already runs on every cycle and the decision model is asked every cycle. Cost: a decision-model call per labelled state, which is already paid in the decided mode.

**Warm start from the rules (D/S).** Starting the reuse network from the freshness rule (distilled by evolution, then fine-tuned on cost) is what made round 3 and 4 work where a start from "always run" collapsed to doing nothing in every seed (`REUSE.md`). General rule: **initialise from the incumbent, and require the learner to beat it on held-out families**, so the floor is today's behaviour.

**Offline / counterfactual reinforcement learning (T).** With logged propensities, estimate a candidate policy's value without running it: inverse propensity scoring `V̂ = (1/n) Σ w_i r_i`, `w_i = π(a_i|h_i)/μ(a_i|h_i)`, and the **doubly robust** estimator that adds a learned reward model as a control variate (Dudík, Langford, Li 2011). Conservative offline methods (CQL, Kumar et al. 2020) penalise value for actions the data never took, which is the right bias for a controller that must not invent behaviour. Limit: both need overlap (the logging policy must have tried what the new one will try) and real data; neither exists yet.

**Constrained reinforcement learning (T).** Frame control as a constrained decision process: maximise `E[R]` subject to `E[C_k] ≤ d_k` for each harm (wrong reuse, unneeded interruption, destroyed work, authority refusals). Use Lagrange multipliers or constrained policy optimisation (Achiam et al. 2017). This is the formal version of the ledger rule "a destructive action that must never happen is a constraint in the kernel, not a price" (`SCORING-LEDGER.md` rule 4), and the reason the kernel remains code: a constraint a network satisfies on average is not a guarantee.

**Preference learning (T).** Pairs of (decision, better decision) from the person's behaviour (an approval granted, a stop pressed, an answer edited) fit a reward model (Christiano et al. 2017). The only route to rewards that are not our own prices. Needs real use.

**Evolution strategies (D).** What this repository uses (`micro/train.js`): rank-shaped, antithetic, all candidates play the same episodes. Works for tiny networks with non-differentiable simulators; cheap; stuck easily at a safe start (round 2 reuse, all seeds at "always run"). Fine as a method for heads under ~10^4 weights.

**Curriculum (T).** Order training by difficulty and add families progressively (Bengio et al. 2009); in practice here: easy families first, then the families where baselines fail.

**Calibration and abstention (D/S/T).** Heads output a margin; `decision.js` fits isotonic calibration margin → P(right) on held-out episodes, and ABSTAIN is a real candidate. Selective prediction theory (Geifman and El-Yaniv 2017) gives the risk-coverage trade-off to report: for each confidence threshold, coverage (how often the head acts alone) and risk (error when it does). The ledger rule "report how often it chose each action" is the practical safeguard against the always-ask / always-run vacuity.

## 4. Not memorising workflows

Failure to prevent: a controller that has learned "when the task smells like X do Y" rather than a rule about state. Known mechanism: **goal misgeneralisation** (Langosco et al. 2022, verified) — an agent keeps its competence out of distribution but pursues a proxy it picked up in training; the paper finds that more diverse training distributions can reduce it. Zod's own instance: the `outside` input identified the one volatile training family, so the network learned "outside means volatile". Controls:

1. **Whole-family splits** for train / validation / test (tested in `tests/unit/reuse.test.js`); never random episodes. Families differ in *mechanism*, not only parameters.
2. **Identity-blind candidates**: score tools by properties (risk class, looks-only, cost, observed volatility, description embedding), never by name; randomise names and descriptions in simulation; mask any input that identifies a family (done for `outside` in round 2+; the mask is in the pack).
3. **Counterfactual families**: include a family where the usual cue is reversed (a catalogue that changes, a status that never does).
4. **Adversarial perturbation of inputs** (a bounded `eps` on each input) with certified margins where the head is small enough for interval arithmetic (`verify.js`, `guarded.js`).
5. **Fresh test families after any repair**, with the pass rule fixed *before* opening the test (done for rounds 3 and 4 of reuse; the round-3 near-miss shows the rule has teeth).
6. **Opposite obligations**: every "never X" proof is paired with "do Y when clearly fine", and every report lists how often each action was chosen.

## 5. Reward design

Principles taken from the ledger and exploits:
- Charge **every consequence once**, from an event the real code reports where possible; "simulator" prices are marked and swept (sensitivity at ×0.5, ×1, ×2, ×4 is in every reuse report).
- **Destructive or irreversible actions are constraints, not prices.**
- Never reward a flag; reward the thing (an unread notice is not worth less because it was marked read).
- **Reward the whole run, not the step**, for delegation and completion: cost per *verified* success (wall time + model calls + interruptions + harm), and success must be judged by evidence the harness can check, not by the model's own claim.
- Authority refusals and asks have a cost; otherwise "always ask" and "always run" are free exploits.
- A price chosen by us is recorded as such with who and when; replacing it needs real notes.

## 6. Benchmarks ("Harness-Bench", to be built)

Task families (each a generator with held-out mechanism variants): lookups of stable data; polling a changing status; read-after-write; search with varying queries; multi-part jobs with dependencies; flaky tools (transient vs persistent failure); rate-limited provider; a tool that needs the person; injected instructions in results; long jobs with context pressure; routines on a schedule; offline (no API) operation.

Metrics, always reported per family and never only averaged:
- success judged by checkable evidence; **cost per success** (time, model calls, interruptions);
- harm: wrong-reuse, stale use, destroyed work, authority refusals, asked-when-fine, allowed-when-unsafe;
- **action mix** (how often each answer was chosen) and coverage/risk at the calibrated threshold;
- chat-model consultations avoided, and consultations needed that were skipped;
- robustness: the same, under input noise, latency changes, a changed tool vocabulary;
- worst family against the baseline (the guard against the queue-and-bell regression);
- baselines in every table: today's decision-model loop, the hand rules, always-ask / always-run / always-reuse, a small LM with a grammar (architecture C), and an oracle ceiling.

Evaluation protocol: train families / validation families (seed, thresholds, margins) / test families **frozen and run once**; any repair creates a new test set; offline policy value with doubly robust estimates on real records once they exist; shadow-mode agreement and outcome checks (`rv`-style) on real use before any hook is on.

## 7. Existing assets and what extends

| Asset | Extends to |
|---|---|
| `jev.decision.v1`, calibration, authorize | the common head interface |
| unified network, guarded training, `verify.js` | per-kind heads, proofs for small heads |
| `reuse-world.js` and the lab's round protocol | template for every family-split study |
| `micro:shadow` and the consequence report | the observability for decision records v2 |
| ledger and exploits record | the reward review process |

Does not extend without new work: anything needing outcomes or candidates (no logging), open tool sets (fixed output slots), recurrent state (no proof tooling), a text encoder (none shipped).

## 8. What would show the whole idea fails

State these now so they cannot be argued away later: (1) a head distilled from the decision model does not beat it on held-out families on cost per success; (2) heads help in simulation and not in real shadow notes (the sim-to-real gap is larger than the gain); (3) a controller with all heads on is worse than one head on (interference); (4) the authority property tests need weakening to let the model do useful work. Any of these would mean the tiny model should stay an assistant to the harness rather than become its controller.
