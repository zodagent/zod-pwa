# Always-on controller v0: a tiny policy that runs the harness 24/7 and beats its rules

Simulation only. `bun run micro:always-on` (about 15 minutes: three candidates of 600 generations each) reproduces every number below, and `-- --pack` rewrites `always-on-pack.js`. Code: `always-on.js` (the game), `always-on-rules.js` (hand-written players), `always-on-learn.js` + `rnn-grad.js` (imitation, evolution), `always-on-controller.js` (the runtime and its authority), tests in `tests/unit/always-on.test.js`.

## What it is

The game never stops. Events arrive by themselves (60% real tasks, 40% false alarms), each with an alert strength that overlaps between the two. Per tick the policy chooses one of the same twelve operations as v1: stay quiet (free), ask the cheap decision model or the large model what an alert is, accept it, dismiss it, work the task (plan, skill, subagents, verify, retry, change strategy, finish), or tidy the context while nothing is going on. Tasks have deadlines. Context fullness and relevance outlive a task, so tidying in idle time is a real option. Reward: +10 per task finished in time, minus 2 more for a real task lost, 1 per false wake-up, 1.5 per large-model call, 0.15 per busy tick, 0.3 per error, 0.5 per refused order.

The three timescales are in the observation, as the design asked: `hasTask` (fast: work the task), `queue`/`alert`/`alertAge`/`verdict` (medium: deal with alerts) and `idleFor` (slow: nothing is happening, so tidy or stay quiet). One 984-parameter recurrent network serves all three.

## Result: 1,000 fresh runs of 240 ticks (about 7.2 real tasks each)

| player | reward | tasks done | missed | false wake-ups | large-model calls* | busy ticks |
|---|---|---|---|---|---|---|
| random legal | -47.2 | 1.7% | 6.64 | 2.17 | 12.4 | 71 |
| simple rules (what a careful engineer writes first) | 5.1 | 56.0% | 2.79 | 1.03 | 10.6 | 71 |
| tuned expert (same rule family, thresholds found by search) | 31.6 | 80.0% | 1.14 | 0.29 | 8.5 | 66 |
| imitation of the expert only | 30.5 | 79.0% | 1.20 | 0.26 | 8.6 | 67 |
| **learned (imitation, then evolution on the reward)** | **40.5** | **90.5%** | **0.39** | 2.00 | **7.6** | 67 |

*model-call units (the large model counts 1, the decision model 0.1). Learned minus tuned expert: **+8.90 reward per run (95% CI ±0.98), better on 66% of runs, and 0.93 fewer model-call units per run (±0.21)**. Three candidates were trained and the best chosen on separate validation seeds; the table uses seeds no choice was made on.

## What it learned that the rules do not do

- **Accept early, because a lost task costs 12 and a false wake-up costs 1.** It accepts 95% of alerts of strength 0.5 to 0.7 where the expert asks first, and about half of those at 0.3 to 0.5. Result: 0.39 missed tasks per run against 1.14. The price is more false wake-ups (2.00 against 0.29). That is the reward working as written, not a free win.
- **Use the cheap decision model on the weakest alerts** (74% of alerts below 0.3 get a check) instead of dismissing them outright. Whether that is wise or just slightly wasteful is not established; it costs 0.15 per check.
- **Fewer large-model calls**: 2.2 plans per run against 2.8, and less tidying in the middle of a task (2.6 against 3.5) because context is kept ready in idle time.
- It does not use the large model to rescue a late task, and almost never skips the retry; the search did not find those worth it here.

## 24/7

One continuous run of 200,000 ticks with the policy's memory never reset, in four windows: reward per 240 ticks 44.7, 40.3, 42.1, 42.7; 64 to 68% of ticks quiet; 0, 1, 1 and 2 refused orders (four in 200,000 ticks). No drift or breakage. The runtime (`always-on-controller.js`) adds: an encoder that never trusts a value, an authority that reads the operation (legal only; no finish without evidence; at most 12 large-model calls per 240 ticks; a watchdog on repeating something that is not working) and holds for any weights (property test with random weights), shadow mode by default (it records what it would have done and acts on nothing), a numbers-only log, and a loop driver that sleeps up to four times longer while it has been quiet.

## What this does not show

- "Better than the teacher" here means better than a rule family I wrote and then tuned, in a game I wrote, on rates I assumed. It says nothing yet about real Zod use, real task arrival, real alerts, or real tool failures.
- The learned policy makes about 0.01 refused orders per run, so it is not perfect; the authority turns those into waiting.
- Evolution picked up the reward's exact prices. If the real cost of a missed task or a false wake-up differs, the same training would give different behaviour; the prices must come from real use.
- Not done: wiring to the real harness (the 23 inputs must be built from the real state store and checked on real runs first; shadow mode comes before any control, as the roadmap says), held-out whole task families, a comparison with gradient reinforcement learning, per-person adaptation, and the "slow" strategic loop that proposes policy changes (here the slow timescale only tidies and stays quiet).
