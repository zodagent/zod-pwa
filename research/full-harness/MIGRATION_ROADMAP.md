# Migration roadmap: from the current Zod harness to a model-controlled one

Principle: **every step ships behind an off-by-default switch, keeps today's behaviour as the floor, and has a gate that can fail.** No phase is "done" because code exists; it is done when its gate is measured. Where a gate fails the roadmap says what to do instead. Effort is given as relative size (S small, M medium, L large) because nothing here has been scheduled or measured.

## Status (updated after the research phase)

**Phase 0 is built, in part, and nothing after it is.** What exists and is tested: the typed state store (`browser-hub/state-store.js`: facts by tool and arguments as hashes, epoch counters per class, freshness; it reproduces the reuse features that are parsed from history lines, tested on 200 random histories), decision records v2 (`browser-hub/records.js`, written beside every cycle note: the decision model's confidence in its chosen and runner-up step, how many steps it chose among, a hash of the tool, the store's counters, freshness of the chosen tool's latest result; numbers only, unknown left out), and a report (`bun run micro:records -- notes.json`) that shows coverage, the decision model's confidence against whether the next step worked, and how often calls repeat a tool whose result had changed. **Not built:** authority verdicts and approvals in the record, a task record with checks and evidence, true propensities (the logging policy is deterministic, flagged `det`), a replay of *heads* over v2 records, and every phase from 1 onward. **Not done:** collecting real data. The report has been run only on synthetic rows and mock-model runs; it has said nothing yet about real use. Phase 0's gate (a week of real use, privacy review) is therefore **not met**.

## Phase 0: the data engine (no behaviour change) — size M

Why first: every later phase needs state, candidates, propensities and outcomes, none of which are recorded (`EXISTING_HARNESS_AUDIT.md` rows 10, 22, 23).

1. A **typed state store** next to the existing journal: task record with checks and evidence flags, fact records with epoch counters, budget, capabilities (`MODEL_CONTROL_ARCHITECTURE.md` §3). Written by the harness only.
2. **Decision records v2** in the existing numbers-only notes: state features, candidate scores, chosen op, margin, propensity, authority verdict, delayed outcome. A mapping version, as `policy-state.js` does today. No content, no keys.
3. **Outcome labelling**: `rv`-style same-result checks (done for reuse), next-step success, evidence gained, person approvals/denials/stops, budget used per run.
4. A replay tool that re-runs any head over old records (`micro:shadow` is the seed of it).

Gate: records from real runs replay exactly (same weights give the same choice, as the shadow report already checks); a week of real use is collected by at least one person with `Keep decision notes` on; privacy review of the fields.
If it fails: nothing else can start; the research stays simulation-only and the claim stays unanswerable.

## Phase 1: shadow the next-operation decision with a distilled head — size M

1. Candidate-scoring head for "next operation" (CHOICE/RANKING with ABSTAIN), initialised from the decision model's choices (behaviour cloning) and trained with DAgger-style relabelling by the decision model in shadow (`TRAINING_AND_EVALUATION.md` §3).
2. A **small-LM-with-grammar baseline** run on the same records (architecture C) so the tiny head is compared with the obvious alternative.
3. Report: agreement with the decision model, **and** outcome-based comparison where the two differ; cost per verified success on Harness-Bench families; action mix; worst family.

Gate (written before opening any test): beats the decision model's choices on whole held-out families on cost per verified success, with no family worse than 5% over the decision model, on both simulation and real shadow records; calibrated abstention keeps harm below the current rate.
If it fails: keep the head as an *advisory shadow* only; do not proceed to control of the loop; investigate observation (what the head cannot see), not capacity.

## Phase 2: judgement heads with clear economics — size M each

In this order, each separately switchable, each with the family-split protocol and a fresh frozen test:

1. **Reuse** (exists; real-notes check of `rv`, then decide whether the shipped round-4 head stays on). Add the typed fact records so freshness is read from epochs, not reconstructed from clipped lines.
2. **Delegation**: when to consult the decision model, a local small LM, the large LM, or the person (the biggest measured cost in the real run).
3. **Context**: what to keep, when to compress (RANKING over exchanges).
4. **Waits and limits**: timeouts, retry waits, read sizes (SCALAR inside hard ranges, `micro/knobs.js`).
5. **Recovery**: retry vs switch vs escalate vs ask.

Gate per head: the Phase 1 gate on its own decision, **plus** the authority property tests for arbitrary weights, plus a regression check that no other head or the baseline loop got worse.
If a head fails: it stays shadow; the others are unaffected (this is why heads are separate).

## Phase 3: completion and evidence — size L, research

The ending decision is the highest-harm and least observable one. Needs a way for tasks to carry **checkable evidence** (checks with evidence flags set by tools, not by the model's say-so), starting with planned runs where it exists. Only after that is `finish` a candidate a head may choose alone; until then completion stays with the decision model (`modelCanEnd` remains off).
Gate: on planned and unplanned families, evidence-based completion is right at least as often as the decision model's done judgement, with early-ending harm priced and the exploit tests from `EXPLOITS.md` repeated.
If it fails: the model never ends runs alone; it may only recommend, and the person or the decision model decides.

## Phase 4: the controller loop — size L

Only if Phases 1 to 3 pass: invert the harness skeleton so the event-driven loop (§4 of the architecture) calls the heads, with the current cycle as a fallback path selected by a setting. Options (named routines) replace hand-wired sequences. The authority layer is separated into its own module with its own tests *before* this phase starts, so the controller can never reach around it.
Gate: parity on the existing end-to-end tests (e.g. `loop-budget`, `reuse-harness`), plus Harness-Bench families, plus adversarial input tests; a canary period where the controller loop is on for the people who opt in, with a one-switch rollback.

## Phase 5: offline operation — size L

Control with no API: candidate sets shrink when producers are unavailable; a local small LM as the content producer; the degraded modes tested. Measure quality loss honestly; do not claim parity with the large model.

## Phase 6: learning from use — size L, research

Preference signals (approvals, stops, edits) into a reward model; offline policy evaluation with doubly robust estimates before any retrain; recurrent state only where explicit features fail; per-person adaptation of calibration and priors, never of enforcement. Each retrain is a new version with the old kept for rollback.

## Things deliberately not on the roadmap

- Training or updating the model online without review.
- Any change to the permission gate, approvals, hard budget ceilings or settings-loosening checks by the controller.
- Replacing the decision model before Phase 1 passes.
- Merging heads into one trunk before per-head gates pass (experiment 1 comes after, to test whether sharing helps).

## Standing rules (unchanged from the research record)

1. Every safety claim has its opposite obligation; every report lists the action mix.
2. Whole-family splits; thresholds chosen on validation; test families run once; a pass rule fixed before the test; a repair means new test families.
3. Prices and scores change only with a ledger entry and a rerun of earlier results (`SCORING-LEDGER.md`).
4. A shadow recommendation is never a training label (`PROGRAMME.md` principle 2); labels come from outcomes or the teacher, stated as such.
5. Never claim more than the measurements show; label simulation as simulation.

## What to decide first

Whether to invest in Phase 0. It costs the most and shows the least, and everything else depends on it. If real data cannot be collected, the honest ceiling of this research is "simulated results on invented families", and the answer to the mission's final question stays "not shown".
