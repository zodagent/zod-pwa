# The real-harness adapter (shadow mode)

**Claim made here, and its limit.** An adapter exists that lets the controller watch the real Zod agent loop, write down what it would have ordered beside what the harness did, and never act. It was exercised on the **real harness code** (the browser hub's decision loop, tools, budget and policy host) driven end to end with scripted stand-ins for the two model back-ends. **No real language model was called**, so this shows the plumbing and the instrumentation gap, **not** how well the controller would manage real work. No claim of real-harness control is made, and none can be made from simulator performance.

## What was built

| file | what it is |
|---|---|
| `src/client/runtime/micro/strategy/shadow.js` | `harnessView` (the observation from a real run, every input labelled), `harnessLegal` (an approximate legal list), `createShadowTap` (one numbers-only record per cycle) |
| `src/client/runtime/browser-hub/policy-host.js` | one hook in the cycle: when the setting `strategistShadow` is `true` (off by default) the tap is called and its record goes to the trace store as kind `strategist`; failures are swallowed; the harness's decision is returned exactly as before (tested) |
| `src/client/runtime/micro/strategy/runtime.js` | the authority (`authorize`) and shadow-mode controller the tap uses: it **cannot act** (`mode: 'shadow'`) and its weights are a private copy |
| `buildScripts/strategy/shadow-lab.mjs` | 150 scripted sessions through the real harness, with scripted decision-model and chat-model back-ends |

The trace store keeps numbers only (by design: no text, nothing the person typed). A record holds: the whole 40-number observation; how many inputs were measured, derived or missing and which (as bit masks); the approximate legal-operation mask; the controller's order (operation, target, agent) and the authority's verdict and refusal code; what the harness actually did (its code, and the nearest controller operation); whether they agree; the controller's decision latency; and, on the **next** cycle's record, how the previous step turned out, the model calls it used and the wall time it took.

## What the harness can and cannot give the controller

Each of the 40 inputs is **measured** (read straight from a harness field), **derived** (computed from something the harness has that was not made for this, such as the text of the history) or **missing** (no such signal: a neutral default is used and the input is listed as missing in every record, so a default is never taken for a fact).

<!-- generated:shadowInputs -->
| input | status in the real harness | share measured | share derived |
|---|---|---|---|
| `tokensLeft` | measured | 1.00 | 0.00 |
| `timeLeft` | derived | 0.00 | 1.00 |
| `ctxUtil` | missing | 0.00 | 0.00 |
| `llmUp` | missing | 0.00 | 0.00 |
| `freeAgents` | missing | 0.00 | 0.00 |
| `skills` | missing | 0.00 | 0.00 |
| `notes` | missing | 0.00 | 0.00 |
| `failRate` | derived | 0.00 | 1.00 |
| `lastResult` | derived | 0.00 | 1.00 |
| `lastInvalid` | missing | 0.00 | 0.00 |
| `consecFails` | derived | 0.00 | 1.00 |
| `pending` | missing | 0.00 | 0.00 |
| `ready` | missing | 0.00 | 0.00 |
| `resolved` | derived | 0.00 | 1.00 |
| `agentEst0` | missing | 0.00 | 0.00 |
| `agentEst1` | missing | 0.00 | 0.00 |
| `priority0` | missing | 0.00 | 0.00 |
| `urgency0` | derived | 0.00 | 1.00 |
| `progress0` | measured | 1.00 | 0.00 |
| `clarity0` | missing | 0.00 | 0.00 |
| `hint0` | missing | 0.00 | 0.00 |
| `known0` | missing | 0.00 | 0.00 |
| `status0` | derived | 0.00 | 1.00 |
| `failures0` | derived | 0.00 | 1.00 |
| `priority1` | missing | 0.00 | 0.00 |
| `urgency1` | missing | 0.00 | 0.00 |
| `progress1` | missing | 0.00 | 0.00 |
| `clarity1` | missing | 0.00 | 0.00 |
| `hint1` | missing | 0.00 | 0.00 |
| `known1` | missing | 0.00 | 0.00 |
| `status1` | missing | 0.00 | 0.00 |
| `failures1` | missing | 0.00 | 0.00 |
| `priority2` | missing | 0.00 | 0.00 |
| `urgency2` | missing | 0.00 | 0.00 |
| `progress2` | missing | 0.00 | 0.00 |
| `clarity2` | missing | 0.00 | 0.00 |
| `hint2` | missing | 0.00 | 0.00 |
| `known2` | missing | 0.00 | 0.00 |
| `status2` | missing | 0.00 | 0.00 |
| `failures2` | missing | 0.00 | 0.00 |
<!-- /generated:shadowInputs -->

## What the controller said beside what the harness did

<!-- generated:shadowPairs -->
| the controller would have ordered -> the harness did | cycles |
|---|---|
| execute → finish | 134 |
| execute → execute | 118 |
| execute → use_llm | 31 |
| delegate → finish | 7 |
| delegate → execute | 2 |
| finish → execute | 2 |
| use_llm → finish | 1 |
| finish → finish | 1 |
<!-- /generated:shadowPairs -->

All figures: `reports/shadow.json`, every record in `logs/shadow/shadow.jsonl` (`bun run buildScripts/strategy/shadow-lab.mjs`).

## Reading it

- **Most inputs are missing.** Of 40, the real harness measures about 2 and lets about 8 be derived; about 30 are defaults. The controller was trained to play a game in which all 40 are measured. Fed this, it plays a different game, and it shows: it proposes `execute` in almost every cycle. The agreement with the harness is therefore mostly the base rate of tool calls, not evidence of anything.
- **The legal list is an approximation.** The harness has no legal-action lister. The adapter says which of the controller's operations the harness could carry out at all; `verify`, `recover`, `skill`, `memory` and `consolidate` are not operations of the real loop, and `abandon`/`wait` map to "ask the person". The controller's vocabulary is richer than what the harness can execute.
- **The controller does not produce an expected outcome**, so "expected versus actual outcome" cannot be recorded: only the actual outcome (success or failure, model calls used, time) of the harness's own step is. A learned outcome predictor would be a separate piece of work.
- **No evidence rule is satisfiable.** The authority refuses `finish` without a verified result (`evidence`); the real harness has no verification step to produce one, which is itself a finding.

## Instrumentation gap: what the harness would need to expose

In order of how much each would change what the controller can see:

1. A list of what is possible now (the legal-action list), per operation and per objective.
2. Per objective, not per run: priority, progress, clarity and kind (plan parts have these in the planner but not in the run object the host sees).
3. Verification as an operation with a result (so `finish` can be authorised by evidence), and recovery as an operation.
4. A token count (the harness counts model calls, not tokens), a context fill, and whether the large model is reachable.
5. Agents: how many are free, how many results are waiting, how reliable each has been (plan parts run in sequence today; there is no pool).
6. Skills and notes kept (counts).
7. The start time of the run (the budget keeps it in a closure), so time left is measured and not derived.

Until at least items 1 to 3 exist, a shadow run can only demonstrate that the controller's proposals are *recordable*, not that they are *good*.

## How to turn it on

Setting `strategistShadow: true` (not in the settings UI; set it through the state API). Rows appear in the trace store as `k: 'strategist'`. Nothing acts on them. To judge them, someone has to look at what the harness did next, which is what `prevOk`, `prevCalls` and `prevWallMs` on the following row are for.
