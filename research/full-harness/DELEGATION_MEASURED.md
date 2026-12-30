# What delegation saves an MCP client: measured, with stand-ins (30 Dec 2026)

**Question.** An MCP client such as Claude Code can call the daemon's tools itself, or give Zod the task (`zod_start`): Zod's decision models then choose each step that needs no words and the client's model is asked only to write (the reply, arguments the decision model could not read, a step it was unsure of). How many requests and tokens does the client's model spend per task, at equal correctness?

**Short answer.** There is a saving against *one* alternative only: the same step API with no decision model (the client chooses every step). Against a client that simply calls the tools itself there is a saving only for tasks of three or more steps whose arguments the decision model can read off the request, and only without prompt caching; with caching it needs five steps and a good decision model. Against a client that batches the steps in one `run_script` (which the daemon's own MCP instructions tell it to do) **delegation costs more in every cell measured (+20% to +265%)**. With a decision model that picks a wrong step 5% of the time, correctness falls from 1.00 to 0.72 (five steps), so those cells are not at equal correctness. **No real model was used**: every number below is a property of the mechanism under stand-in assumptions, not a prediction for real use.

## Method (`buildScripts/delegation-lab.mjs`, results in `delegation-results.json`)

- **The hub is the real one**: `createBrowserHub` and the step API (`hub-host/steps.js`, `writer.js`) that the daemon runs; the real harness loop, gate, argument reading and consult path. Stand-ins: the daemon's tools (answer with a known value), the **decision model** (answers `/decisions` questions from the task's script), the **client's model** (never errs; reads its progress off the evidence in the ask). No model call, no credit.
- **Tasks**: n steps (1, 2, 3 or 5), each a read-only daemon tool with the argument its request names ("please use fs_read on /srv/data/f12.txt then web_search on … and tell me what you found"); 300 tasks per cell, seeded. Correct = the daemon ran exactly the asked calls, in order, and the reply carries the last value.
- **Arms** (same tasks, same tool results): `direct` (one client turn per tool call, then the reply: n + 1 turns); `script` (one `run_script` for all n steps, then the reply: 2 turns; assumes the client writes the script right first time, which is only possible when the steps do not depend on each other's results); `caller` (the step API with **no** decision model: the client is asked for every step and argument); `decided` (the step API with the decision-model stand-in).
- **Cost of a client turn**: tokens = characters / 4 (an approximation). A turn's input is the client's fixed prefix (the daemon's tool list and instructions, **measured from the real daemon: 29,394 + 4,112 bytes**, plus 2,092 for the three hub tools in the step arms) plus every earlier turn's output and tool result. "No cache" counts all of it every turn; "cache" counts the context a turn shares with the previous one at 0.1. **Prices are assumed**: input 1, cached input 0.1, output 5, and a decision-model token 1/75 of an input token (the ratio the earlier research used, `research/real-session`; not a measured price). Decision-model requests are counted in the cost.
- **Decision-model knobs** (assumptions, swept): it reads an argument off the request with probability 1 / 0.9 / 0.5 / 0 (0 is the case where each step needs the previous result); it is unsure on 10% of steps (then it looks again, and may consult the client for one step); it confidently picks the wrong tool 0% or 5%. Its "done" judgment is always right.
- The ask payload was tightened once after a 20-task smoke run (tool lists as names, no stats or label): it was 117% above `direct` at n = 1 before; nothing else was tuned on these results.

## Results (cost relative to the arm named; N = 300 per cell; differences under about 2% are noise)

Typical mix (n = 1, 2, 3, 5 with weights 0.4, 0.3, 0.2, 0.1), decision model reads arguments:

| decision model | client turns (direct / script / caller / decided) | decided vs **caller** (no cache / cache) | decided vs **direct** | decided vs **script** |
|---|---|---|---|---|
| ideal (reads all, never unsure) | 3.1 / 2.0 / 5.1 / 3.0 | **-42% / -17%** | +5% / +9% | +63% / +20% |
| reads 90%, unsure 10% | 3.1 / 2.0 / 5.1 / 3.15 | -39% / -16% | +10% / +11% | +71% / +22% |
| reads 50%, unsure 10% | 3.1 / 2.0 / 5.1 / 3.7 | -28% / -11% | +30% / +17% | +102% / +29% |
| reads none (each step needs the last result), unsure 10% | 3.1 / n/a / 5.1 / 4.4 | -13% / -4% | +58% / +27% | n/a |

By task length (decision model reads 90%, unsure 10%, never wrong), decided vs direct, no cache / cache: **n = 1: +66% / +21%; n = 2: +13% / +12%; n = 3: -12% / +5%; n = 5: -38% / -7%**. Client turns: direct 2, 3, 4, 6; decided 3.07, 3.13, 3.23, 3.39 (start, one ask for the reply, one more turn to relay it, plus a few extra for unsure steps and unread arguments). Decision-model requests: 2.7 (n = 1) to 9.4 (n = 5) per task, small and cheap here (they are inside the cost above).

Correctness with a 5% wrong-tool decision model (reads 90%): 0.967 (n = 1), 0.910, 0.867, **0.720 (n = 5)** against 1.000 for every other arm. That is not equal correctness: the harness has a gate and a consult path for doubtful steps, but this stand-in is wrong *confidently*, and nothing here catches it.

## What this says, and what it does not

- **Measured (mechanism, stand-ins)**: the decision model removes the client's step choices (a `step` ask per step, and an `args` ask for what it could read): that is the 39-42% (no cache) or 16-17% (cache) against the same API without it. A step API has a fixed floor of three client turns (start, the reply ask, relaying the reply), so a one-step task costs more than doing it directly.
- **Measured (mechanism)**: the saving is hostage to the decision model's accuracy twice: unread arguments each cost an extra client turn, and a confident wrong step is a wrong result. Both were assumptions here.
- **Reading, not measured**: a client that batches (the daemon tells clients to) has the cheapest path for steps that do not depend on each other, and delegation cannot beat it. Delegation could still pay where steps depend on each other *and* the decision model can still choose them (the "reads none" row is the case where it cannot read arguments, and there it loses to `direct`), or where the client's model is much more expensive than the decision model's price assumed here, or where the client cannot batch.
- **Not measured**: any real decision model, real clients' behaviour (how often they batch, how well they write scripts), real token counts (characters / 4 here), prompt-cache hit rates, the replay lever (a repeated task needs no decision and no arguments; off by default, needs "model in charge") and the render lever (the harness writes the reply itself from look-only results, which would remove the reply ask and one turn: that is the one change that could bring the floor from 3 turns to 2; it is not on for callers). Nothing was run on the installed daemon with a real client.
- **Do not** quote these numbers as a saving of real use. Next measurement: run Claude Code through `zod_start` on real tasks against the same tasks done directly, count requests and tokens from its own log, with the decision model Zod ships.

## A first real-model check (30 Dec 2026, four tasks, not a measurement of cost)

With a real chat model (OpenRouter's free router) and the real decision model Zod uses by default (`typesafe/jev-1.16` on OpenRouter), against the real daemon, a scripted client (never wrong) played four tasks through `zod_start` / `zod_next`:

| task | asks the client was given | the daemon ran | correct | client turns, step API vs direct |
|---|---|---|---|---|
| read one file | args, reply | fs_read | yes | 4 vs 2 |
| list running shell commands (no arguments) | reply | shell_list | yes | 3 vs 2 |
| list one folder | args, reply | fs_list | yes | 4 vs 2 |
| read a file, then list a folder | args, reply | fs_read only | **no**: it finished after the first step | 4 vs 3 |

What it shows, on four tasks: the real decision model chose the right tool every time it chose, but it never read the path off the request (every task with an argument cost the client an `args` ask), and on the two-step task it judged the work done after one step. At this sample size that is an observation, not a rate. It supports the lab's reading rather than the ideal rows: with this decision model the step API costs the client more turns than doing the call itself on tasks of one or two steps. The same key also answered the person's own chat through the daemon (the decision model chose, the chat model wrote the arguments and the reply, the tool ran in the daemon).
