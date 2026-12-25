# Reuse: can the small network tell when an earlier tool result can stand in for another call?

Question (from a real run: `models_list {"query":"free"}` ran twice with identical arguments, and most of the time went to the chat model drafting arguments): **before the chat model drafts a tool call, can a
small network choose between reuse the previous result of this tool, run it again, or ask the decision model, across task kinds it was not trained on?**

Everything below is **simulation**. No real note has recorded this decision yet, and the prices are the author's (ledger v3). Run it with `bun run micro:reuse -- [--round 2] [--final]`; reports are in `reuse-1/` and `reuse-2/`.

## What was built

- `micro/reuse-infer.js`: a second, separate network (13 inputs, 8 hidden, 3 outputs, 139 weights) and a **kernel that is not learned**: a tool that changes things, a failed earlier result, no earlier result, or arguments known to differ are never reused, for any weights (tested over random weights). Permissions, the gate and run termination are not touched.
- `micro/reuse-world.js`: tasks from 15 families (catalogue, live status, file read after a write, searches with different queries, memory recall, directory listing, clock, a long-lived web fetch, a message-sending tool, ...). Whether a result is still right depends on the family (never changes / changes with time / changes after a relevant write / changes every call). The network sees only what the harness knows before drafting (age, writes since, whether earlier repeats differed, whether the arguments were already read off the request, ...), never the family.
- Baselines: always run again, always reuse (kernel still applies), the old identical-call rule, a hand-written freshness rule (its age limit tuned on the training families only), always ask, and an oracle ceiling.
- Splits are **whole families** (tested). The seed and the margin are chosen on validation families; the test families are run once, at the end of each round.
- Shadow in the app: `policy-host.js` writes numbers-only fields (`u0..u12`, `ru` answer, `rawu`, `mu` margin, `vu` weights version, `mapu` mapping) beside a cycle note whenever the decision model chose a tool that already ran in this run, and the next note carries `rv` (1: the call really returned the same result, 0: a different one). `bun run micro:shadow -- notes.json` prints the counts. **Active, off by default** (settings `modelInCharge` and `modelCanReuse`, shown under Decision notes): when both are on and the network answers reuse (or answers ask while the decision model has already read arguments identical to the earlier call's), the earlier full output of that looking-only tool is put in the conversation as this step's result and neither the chat model nor the tool is asked (a decision row says so). With either switch off nothing acts. "Ask" is implemented as the simulator modelled it: one yes/no question to the decision model (`decider.judge`, reuse on 0.5 or more; if it cannot be asked the call is made). Its real accuracy and cost are **not measured**; the simulator assumed 92% and 1.5. It was made active because the person asked for it to act, not because the results justify it.

## Results (cost: seconds-equivalent per task; lower is better; 600 tasks per family)

**Round 1** (train: catalogue, status, fileRead, search; validation: memoryRecall, dirListing; test: clock, docFetch, sendMessage).

| test families | always run | always reuse | identical-call | freshness | network |
|---|---|---|---|---|---|
| judgement only (reuse or run again) | 236.0 | 485.2 | 391.3 | 249.6 | **487.5** |
| with asking | 236.0 | | | 249.6 | 206.7 (always ask 220.0) |

The judgement-only network **failed**: on `clock` (changes every call, never seen in training) it reused on all 15 calls per task (15.1 stale results, cost 918 against 164). On the training and validation families it had beaten every baseline (train 186.9 against 227.3 always-run and 210.8 freshness; validation 98.7 against 174.4 and 154.2), so held-out families found what random episodes would not have. Probable cause: `outside` (whether the tool reaches outside Zod) identified the one volatile training family, so the network learned "outside means volatile" rather than anything about volatility. That is an inference from the inputs, not a tested cause.

**Round 2** was made *after* seeing that failure: `outside` is hidden from the network, two more training families were added, the round-1 test families became validation (they have been seen), and four new test families were written (sensor, releaseNotes, tmpList, shellStatus, plus sendMessage). Because it follows a seen failure it is a repair, not a blind test.

| test families | always run | always reuse | identical-call | freshness | always ask | oracle | network |
|---|---|---|---|---|---|---|---|
| judgement only | 251.8 | 455.2 | 378.4 | 220.9 | | 161.8 | **251.8** (answers "run again" every time: no saving, no harm) |
| with asking | 251.8 | | | 220.9 | 207.6 | 161.8 | **197.1** |

- Judgement only, all four training seeds (and three longer runs of up to 800 generations) stayed at "always run again". Either the visible inputs carry too little signal at these prices, or the optimiser cannot find it from a start that leans to running; **this was not separated**. The hand freshness rule does find a small gain (220.9, mostly from `releaseNotes`: 134 against 337), so some signal exists.
- With asking: 197.1 against 251.8 always-run and 207.6 always-ask. 2.91 of the 3.22 chat-model drafts per task that could be skipped were skipped; wrong reuses 0.24 stale and 0.06 wrong-request per task. It answered reuse **0%**, run 53%, ask 47% (the kernel decided 23% of points): it chooses between running and asking, never to reuse alone. Most of its saving is what always-ask already gives; its own contribution is the ~10 units from skipping some asks. On `sensor` (changes every call) it is **worse than always-run** (298 against 259; 0.57 stale per task).
- Raising the price of a wrong reuse (30, 60, 120, 240) is in `reuse-*/report.txt`: the asking network stays below always-run through 240 on round 1 test families; the freshness rule does not.

## What this shows and does not show

Shown (simulation only): a small network can use pre-drafting state to skip chat-model drafting on whole task families it did not train on **when the decision model can be asked**, and it beats a tuned hand rule and the old identical-call rule there. The old identical-call rule is worse than always running everywhere it was tested (it ignores freshness).

Not shown:
- That the network judges reuse **by itself**. Judgement only, it failed (round 1) or did nothing (round 2).
- That the asking result survives real use: it rests on an assumed 92%-accurate decision model that costs 1.5 against 20 for drafting (the active path now asks the real decision model, but its accuracy here is unmeasured). "Ask" is a cheap oracle in this cost model, which is how the first network exploited it (the same shape as the exploits in `EXPLOITS.md`).
- That the families, prices (ledger v3), or the mapping from real history lines resemble real use. The real mapping (`policy-state.js` `reuseState`) reads clipped history lines and has not been compared with real notes.
- That acting is safe or useful: the active path (including the ask) has unit tests only (switches off by default; a changing tool is never reused) and has not been run against a real model or a real run. Real shadow notes (`rv`: did the call really return the same result) should be read before anyone leaves it on.
- **The kernel stays plain code, outside the network.** It is in the same module as the network now (`reuse-infer.js`) and applies to every answer, but it is deliberately not learned: a veto that is only as good as trained weights is not a safety limit, and the random-weights test only holds while it is code. Making the network learn it as well, with the code as a backstop, is possible and untried.
- The network is not part of the 1,420-weight unified network (the frozen baseline 2 is not retrained).

## Round 3 (after round 2's test families were seen; written after the person asked for the open problems to be attacked)

Three changes, made together, so the result cannot say which one mattered: the network starts from the hand freshness rule (distilled into the weights by evolution, then fine-tuned on cost with a smaller step), a training-only price of 5 whenever it wants to reuse what the kernel forbids, and training on every earlier family. Validation: round 2's test families. Test: `sendMessage` and four new families (weatherNow, schemaLookup, logTail, bookmarkList). **The rule for shipping it was written before the test was opened:** it must beat the freshness rule and always-run on test cost and be no more than 5% over always-run on any one family.

Test (judgement only, 600 tasks per family): always run 205.3, freshness 193.7, **network 185.0**, oracle 139.0, always reuse 430.0, identical-call 340.6. Price sensitivity (wrong reuse 30, 60, 120, 240): network 178.6, 185.0, 197.8, 223.3; freshness 185.7, 193.7, 209.8, 242.1; always run 205.3. At 240 it is worse than always running.

- It makes real choices for the first time without asking (reuse 18%, run 82%), saves 1.32 of the 2.97 possible chat-model drafts per task, with 0.07 stale and 0.15 wrong-request reuses per task. It earns its win on `schemaLookup` (71 against 178) and is a little better than the rule elsewhere; on `weatherNow` it loses to always running (269 against 256, +5.1%), which **fails the per-family rule by a hair, so it missed the rule fixed beforehand**, so round 4 followed (below). Round 3 was never the shipped network.
- **The learned kernel did not hold up.** Without the veto the network wanted to reuse past the kernel 2.41 times per task on the test families, mostly `sendMessage` (a changing tool, a kind it never trained on); the freshness rule's own figure on the same states is 1.89. The price made it comply on training kinds (0.00) and failed on a new one. This is why the kernel is code: it is not something to trust a network to have learned.
- This is one seed choice out of four and one test, with prices and families that are mine. The size of the gain over the freshness rule (about 9 units of 194) is small against the assumptions.

## Round 4 (the shipped network): fix what round 3 showed, then test on new families

Changes aimed at the two round-3 failures: a second changing tool (`deleteNote`) and two more time-based tools (`tide`, `queueDepth`) in training, plus every earlier family except the five used for choosing the seed and margin (`sendMessage`, `shellStatus`, `weatherNow`, `schemaLookup`, `logTail`, `bookmarkList`). Six new test families (stockQuote, ticketStatus, readme, noteWrite, pidList, eventStream). **Rule fixed before the test was opened:** beat the freshness rule and always-run on test cost; no family more than 5% over always-run; at most 0.1 wanted violations of the kernel per task.

Test (judgement only, 600 tasks per family): always run 234.1, freshness 227.9, **network 220.2**, oracle 164.7, always reuse 474.9, identical-call 365.2. Worst family against always-run: ticketStatus +3.1% (263 against 255), stockQuote +1.0%. Wanted past the kernel: **0.02 per task** (round 3: 2.41), including on `noteWrite`, a changing tool it never trained on in that exact form. It passes all three conditions, so it is the shipped network (`reuse-pack.js`, version f0fe7ad6b3b2, 8-bit copy agreeing with the full one on 99.85% of states).

Limits that remain: it reuses 11% of points and saves 1.14 of the 3.00 possible chat-model drafts per task; its gain over the freshness rule is 7.7 units of 228; at a wrong-reuse price of 120 it is slightly worse than always running (236.5 against 234.1) and at 240 clearly worse (268.9). The shipped network never answers "ask", so the decision-model question is exercised only by the policy-host tests. The kernel is still plain code: that it now wants to violate it rarely is a measurement on these families, not a reason to remove the check. Rounds 1 to 3 were rerun after the family table grew and give the same numbers (round 1 and 2 reports gained a column).

## The active path through the real harness

`tests/unit/reuse-harness.test.js` drives the real harness with a mock decision model and a mock chat model (no live calls), alternating looking-only calls:

- Switches off, or only `modelInCharge` on: nothing is reused and the decision model is never asked about reuse.
- Both on, **arguments already read by the decision model** (`zod_status`, `models_list`): nothing is reused or asked; the network answers "run again" (no chat-model draft to skip, so by the simulator's costs running is right).
- Both on, **arguments the decision model did not read confidently** (`chat_manage`, whose op the mock decision model is unsure of): in a run of 10 calls the network asked the decision model 4 times. With a mock "yes", 4 calls were reused, 6 tool runs were made (10 without reuse), and fewer chat-model requests to draft arguments were made. With a mock "no", nothing was reused and all 10 ran. Each reuse replaced exactly one tool run.

This shows the path works end to end with the shipped (round 4) weights. It does **not** show the real decision model answers well: the "yes" and "no" are scripted.

## What cannot be fixed from here

The prices (ledger v3), the family list and the 92% / 1.5 decision-model figures are assumptions. Only real notes can replace them: with `Keep decision notes` on, every tool call that repeats a tool already used gets the network's answer and, on the next note, whether the call really returned the same thing (`rv`). Read that with `bun run micro:shadow -- notes.json` before leaving `modelCanReuse` on. Nothing in this repository can stand in for that.
