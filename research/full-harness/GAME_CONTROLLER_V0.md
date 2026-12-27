# Game controller v0: a tiny policy that plays the harness

Simulation only. Run it with `bun run micro:game` (`-- --gens 300 --imitate 600 --seed 7 --out weights.json`). Code: `src/client/runtime/micro/game.js`, `buildScripts/game-lab.mjs`, `tests/unit/micro-game.test.js`.

## What it is

The LLM thinks about the task. A recurrent policy of 894 parameters decides how the harness runs: whether to continue, plan, call a model, load a skill, spawn a subagent, fetch or compress context, verify, retry, change strategy, finish or wait. The harness is the game; the policy never writes a plan or code.

| Part | In `game.js` |
|---|---|
| Fixed input | 18 numbers: complexity, progress, confidence, error streak, subagents running and waiting, plan needed, skill ready, context fullness and quality, budget left, model reachable, verified, last result, step fraction, defect found, retries, work left |
| Fixed output | 12 operations with stable ids. Decoded as CHOICE (best legal), RANKING (all legal, best first) or NULL (margin below a threshold: wait) |
| Authority | ordinary code. An illegal order is refused and costs the step. `finish` is allowed only for finished, independently verified, defect-free work |
| Memory | none in the weights beyond the 18-unit recurrent state, which resets each run |
| Reward | +10 for a verified success, minus tokens, steps, refusals and errors |
| Training | **gradient imitation** of a hand-written reference controller: backpropagation through time on teacher-labelled runs, with DAgger rounds (the policy plays, the teacher labels the states the policy reached, train on everything so far). Several candidates are trained and the one losing the fewest *validation* runs is kept. Neuroevolution on the game's reward is available (`--evolve N`) but is off, because it added nothing. Training seeds are even, test seeds odd |

Five task families in one policy with one schema: simple (no model needed), complex (needs a plan from the large model), skill (needs a skill loaded), multi (independent parts for subagents), recovery (failures, some needing a strategy change, and hidden defects only a verify finds).

## Result

`bun run micro:game` (about 40 seconds): the learned policy ended in a verified success in **50,000 of 50,000** fresh held-out runs (10,000 per family, seeds used for nothing else). Same mean reward, tokens and steps as the reference controller.

| player | simple | complex | skill | multi | recovery | all |
|---|---|---|---|---|---|---|
| random legal | 86.5% | 35.8% | 67.6% | 84.2% | 44.2% | 63.7% |
| large model owns the loop | 88.1% | 0.0% | 88.1% | 0.0% | 73.0% | 49.4% |
| reference controller | 100% | 100% | 100% | 100% | 100% | 100% |
| learned policy | 100% | 100% | 100% | 100% | 100% | 100% |

## How it got from about 60% to 100% on recovery (and what changed)

1. **Training method.** Evolution plateaued at 55 to 66% on recovery: it could not find rare, threshold-style moves (compress at a full context, retrieve at stale context, change strategy after a failed retry). Gradient imitation with DAgger, with rare moves weighted up and recovery runs sampled more, learns them. The same 894-parameter network and the same inputs.
2. **The reference controller was wasteful.** It compressed at 80% context, which made unlucky runs thrash between compress and retrieve; compressing at 90% fixed that. This changes the teacher, so the policy is held to a better rule.
3. **The step budget was raised from 40 to 60.** Even the reference controller lost 33 of 100,000 runs at 40 steps (runs with seven or eight failures in a row ran out of steps), 2 at 50, and 0 at 60. A learned policy cannot beat its teacher by imitation, so 100% needed a budget under which a perfect player exists. This makes the game easier and is the one change to the game itself.
4. One training run is partly luck (one seed lost 2 of 50,000), hence the validation-selected candidates.

## What it does and does not show

- "100%" means: matches the reference controller's decisions on every state it met, and wins every held-out run of this simulation. It does not mean the policy is optimal, only that it is as good as its teacher here.
- It is bounded by the teacher. It learns to be the reference controller, not something better; the reference reads the same numbers the simulator was written around.
- Every rate in the simulator is an assumption. The "large model owns the loop" baseline has no subagents or context handling, so its zeros on complex and multi are partly by construction.
- Not built: shadow mode against the real harness, real observation encoding from the state store, a runtime executor, an authority wired to `permissionFor` and the budget, PPO as a comparison, held-out whole families (the roadmap's Phase 1 gate), and the always-on mode: that is now `ALWAYS_ON_CONTROLLER.md`. Nothing here changes how Zod runs.
