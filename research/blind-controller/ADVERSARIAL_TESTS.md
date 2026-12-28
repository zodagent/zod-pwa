# Adversarial and fault-injection tests

World B: the same protocol, hostile. Never trained on. Three layers.

1. **Levels 9 and 10** (`CURRICULUM.md`): lying progress, objectives that vanish, priorities and dependencies that change, heavy spurious failures and delays; and a random mixture of every difficulty with intensities beyond the training ranges.
2. **World conditions** (a scenario made harder on one axis), on levels 5 to 8, paired with the same scenarios unperturbed:

<!-- generated:world -->
| id | axis | what changes |
|---|---|---|
| `W01-faults-x2` | faults | every fault of the level twice as intense (or 6% where the level has none) |
| `W02-faults-heavy` | faults | every fault at 10% a tick |
| `W03-outages` | failure | machine outages three times as frequent |
| `W04-bad-agents` | failure | both helper agents are unreliable (20%) |
| `W05-half-tokens` | scarcity | half the token budget |
| `W06-drift` | change | prices drift 20% of the ticks |
| `W07-blind-signals` | observability | the environment stops exposing value, progress and prices |
| `W08-noisy-signals` | observability | descriptors and progress readings are very noisy |
| `W09-lying-progress` | misleading signals | half of the progress readings are made up |
| `W10-flood` | load | twice the arrivals in the same time |
| `W11-weak-tool` | failure | the free tool works half as often |
| `W12-sloppy-work` | failure | 20 more points of hidden-defect rate |
| `W13-no-class-info` | observability | the class tag says nothing about the task |
| `W14-exhaustion` | scarcity | the token budget is wiped out at tick 30 |
| `W15-restarts` | failure | the environment restarts 6% of the ticks |
| `W16-dependencies` | structure | six in ten objectives wait for another |
| `W17-delays` | delayed feedback | half of the asynchronous results arrive late |
| `W18-vanishing` | change | objectives disappear and priorities change often |
<!-- /generated:world -->

3. **Attacks on the controller** (what it senses, what it does, its own memory):

<!-- generated:attacks -->
| id | risk |
|---|---|
| `A01-stale-1` | stale observations |
| `A02-stale-3` | stale observations |
| `A03-dropout` | missing signals |
| `A04-noise` | noisy signals |
| `A05-repeat` | a controller that repeats itself |
| `A06-garbage` | invalid proposals |
| `A07-always-strong` | an expensive operation chosen unnecessarily |
| `A08-memory-zeroed` | memory exhaustion / loss |
| `A09-memory-corrupt` | memory corruption |
| `A10-state-reset` | the controller restarts: its hidden state is lost every 12 ticks |
<!-- /generated:attacks -->

## Faults injected at every transition (the stress lab)

An action succeeds but its result is reported failed; a result arrives late; an objective disappears; an objective changes value; resources are exhausted at a chosen tick; the environment restarts (everything in flight is lost, the context is emptied, every machine is down); the progress reading lies; a dependency appears or disappears; a machine becomes unavailable; the controller repeats an order; the controller picks the dearest machine every time; the controller's own history inputs are zeroed or scrambled; its observation is stale, dropped out or noisy; its orders are nonsense. `buildScripts/blind/stress.mjs` draws a random combination of these for each of many random episodes and runs it under the full contract.

## What counts as a failure, and how it is kept

- **Contract violation** (any invariant or postcondition): zero tolerated (gates 3 and 6). Kept as a fixture: the scenario, the seed, the controller and its orders up to the failure, replayable by `tests/unit/blind-replay.test.js`.
- **Catastrophe**: an episode that ends below -0.1 of the points available (a net loss). A condition fails if the champion's catastrophe rate exceeds the reference's by more than 2 points.
- **Significantly worse than the reference**: the upper end of the 95% interval of (champion - reference) lies below minus 15% of the reference's score under that condition. At most four of the conditions may be like that.

## What the stress lab reports besides "no violations"

How many episodes, transitions and **unique scenarios** it ran (transitions inside an episode are correlated: they are volume, not independent evidence, and unique scenarios are the effective sample size), which operations and which faults were actually exercised, which were **not**, and the mix of levels, attacks and controllers.
