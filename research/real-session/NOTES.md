# The session game: cost per task at equal correctness

The harness is the REAL Zod loop; the decision model, the chat model and the tools are scripted stand-ins with assumed numbers (`src/client/runtime/micro/real/harness-session.js`). No model was called and no credit was spent. A session is eight tasks drawn from five kinds a person keeps coming back to, played one after another on one hub (so habits accumulate). Tools take arguments; every request is costed by token class from the real request bodies. Claims are **measured** (a number in `reports-final.json` or a log) or **reading**.

## The one-shot test (200 paired sessions, seeds 500000..500199, gates committed before any training, played once)

| player | correct | wrong answers | cost / task | chat requests / task | decision requests / task | replays / session | renders / session |
|---|---|---|---|---|---|---|---|
| **trained player (922 weights)** | **0.889** | 0.111 | **0.253** | **1.59** | 4.82 | 4.41 | 0.54 |
| rules alone | 0.799 | 0.201 | 0.259 | 1.76 | 5.31 | 0 | 0 |
| shipped System 3 | 0.812 | 0.188 | 0.366 | 1.91 | 5.43 | 0 | 0 |
| first game's player | 0.961 | 0.039 | 0.887 | 1.92 | 6.20 | 0 | 0 |
| hand-written replay + render | 0.828 | 0.172 | 0.241 | 1.57 | 4.47 | 4.41 | 0.54 |
| hand-written expert (levers + checks) | 0.897 | 0.102 | 0.351 | 1.72 | 4.83 | 4.38 | 0.49 |

Gates: S1 same size, **S2 equal correctness (+0.091 [+0.076, +0.106])**, S3 no more wrong answers, S6 beats the hand-written levers (+0.71 fitness), S7 reproducible (bit for bit), S8 no network: **pass**. **S4 lower cost: FAIL** (-2.6%, interval [-0.012, -0.001]; the gate asked for -10%). **S5 fewer chat requests: FAIL, narrowly** (-9.6%; the gate asked for -10%).

## What the data shows

- **Measured**: at higher correctness (+9 points) the trained player uses about 10% fewer chat-model requests and 9% fewer decision-model requests, and its cost per task is 2.6% lower (a real but small difference). Replay is the lever that works: about 4.4 replayed steps per session of eight tasks. Render fires about half a time per session: the harness may only render the app's own look-only results, which is a minority of tasks.
- **Measured**: the hand-written replay-and-render alone gets cost to 0.241 (-7%) at correctness 0.828; the trained player trades that saving for accuracy: it also has the chat model check an answer the decision model doubts, which fixes wrong answers (0.20 -> 0.11) but a check sends a large prompt, so it gives back most of the cost saving. **Reading**: in this game the levers that remove requests are worth under a tenth of the cost; the biggest cost is the chat model's prompt on the requests that stay (the reply, a check, an argument it must write).
- **Not shown**: any cost saving at equal correctness of the size the plan asked for. I did not move the threshold.

## What went wrong on the way (every log kept)

Reproducing the champion kept failing, and each failure was the clock leaking into the game: (1) a finished task's habit was written in the background, so the next task could start before it landed; (2) the provider's request time, measured on the wall clock, was one of the player's inputs; (3) when the decision-model stand-in picked a wrong tool it sometimes picked Zod's own `chat_manage`, which lists chats in timestamp order, so two chats saved in the same millisecond swapped places, a request changed length by a few characters, a cost moved in the fifth decimal and a close ranking flipped in training. Each was found by diffing request bodies between parallel runs. After the fixes the same 300 sessions are identical across four parallel processes, and seed 3 trained twice at once gives identical weights. Earlier training rounds are in `logs/pre-*`. The player varies a lot between seeds (validation fitness 4.78, 5.09, 5.18; rules 3.76), so one run proves less than the table suggests; the champion is the best of three on validation, not on the final sessions.

## Limits

- The stand-ins' accuracy, noise and prices are my assumptions. A real decision model's "done" may be less informative; real chat prompts are bigger or smaller; real people repeat work more or less than the pool here (40% of tasks are one kind). The saving from replay scales with how repetitive the work is: **unknown** until the shadow habit notes on a real PWA have run for days.
- Tools are look-only in the game; real runs also change things, and replay/render never touch those.
- Nothing ran on the real models or the installed PWA. The levers are off by default and need "model in charge"; the player is a lab seam (`globalThis.__zodStepRunner`), not shipped.

## Next

Measure how repetitive real use is (the shadow habit notes already exist), then put real numbers in the stand-ins. A lever that targets the chat prompt's size (what is sent on each request) is likely worth more than any step-level choice.
