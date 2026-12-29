# The real-harness game: what it showed

Everything here is a game on the REAL Zod loop (browser-hub) with three scripted stand-ins: System 1 (the decision model), System 2 (the chat model) and the daemon's tools. No model is called and no credit is spent. The stand-ins' accuracy, noise and prices are my assumptions (`src/client/runtime/micro/real/harness-game.js`), not measurements of real models; the first thing to do with real runs is to replace them with measured numbers. Each claim is **measured** (a number in `reports-final.json` or a log) or **reading** (my interpretation).

## Final test (400 paired games, seeds 90000..90399, played once, gates committed before any training)

| player | score | done | honest report | wrong answer | chat requests / game |
|---|---|---|---|---|---|
| **trained player (920 weights)** | **7.09** | 79% | 14% | 7% | 1.67 |
| rules alone | 5.28 | 65% | 14% | 22% | 1.31 |
| shipped System 3 in charge | 5.17 | 65% | 14% | 22% | 1.50 |
| hand-written expert reflex | 4.97 | 65% | 10% | 26% | 1.34 |

Gates: G1 same size, G2 beats the rules (**+1.81 [+1.34, +2.28]**), G3 beats the expert (+2.12), G4 no more wrong answers, G6 reproducible (retraining gives identical weights), G7 no network: **pass**. **G5 (no more chat requests than the rules, margin +0.15): FAIL**: the player spends +0.36 chat requests per game.

## What I take from it

- **Measured**: a 920-weight player, trained by evolution in the game, runs the real loop better than the rules and than the shipped System 3 (which does not help: 5.17 against 5.28). It learned one thing: when System 1 says "answer" but its own "done" number is low, ask the chat model to check before answering. Wrong answers fell from 22% to 7%.
- **Measured, against the cost goal**: it does this by consulting the chat model more, so it is **not cheaper**. In this score it still wins because a wrong answer costs 4 and a chat request 0.5: it would stop winning only if a chat request cost more than about 5.5 (eleven times my assumption). Reading: the step-level levers System 3 has buy accuracy, not savings.
- **Measured**: even a player that knew every hidden fact gained only +0.4 from these levers on a clean version of the game, and the headroom in the final game came mostly from catching premature answers. The step-level choices are a small part of what a run costs; the cost is the requests for arguments and for the reply.

## What went wrong on the way (all logs kept in `logs/`)

1. Run 1 climbed back to exactly the rules' score and stayed there. Cause: System 3 could act only on a tool call, never on an answer, and a premature answer is the commonest slip. With steering on it may now check an answer (off by default; a test covers it).
2. An oracle gained only +0.39. Cause: my System 1 stand-in kept retrying a step that fails for good and never moved on, so those games could not be won. Fixed.
3. The stand-in's "done" number was truthful by construction, which made the veto too easy. It is now noisy. The three players scored 6.83, 7.54 and 7.56 on validation (rules 6.03): the seeds differ, so one run proves less than the table suggests.

## Limits

- The stand-ins are mine. A real decision model's "done" may be less informative than the noisy one here, and real tools fail in more ways.
- Tools in the game take no arguments and replies are one request; on the real harness the chat model writes arguments and the reply, which is most of the cost. The game does not yet contain the levers that would cut it (replaying what worked, answering from a tool's output without a chat request).
- The champion is the best of three on validation; the final games were not used to choose.

## Next (not done)

Make the game's costs real (tools with arguments the chat model must write, a reply that can be rendered from the tool's output) and give the player the levers that remove requests: replay a habit, skip System 1, render the reply from the result. Then judge it by cost per task at equal correctness, not by score alone.
