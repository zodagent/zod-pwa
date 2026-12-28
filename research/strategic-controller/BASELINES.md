# Competitors

Every competitor receives exactly what the learned controller receives: the 40-number observation and the list of legal actions. None sees the scenario's parameters, the seed, or hidden state. The panel is built by `competitors.js` (`panel(tuned)`), the learned controllers by `select.mjs`.

## The panel

<!-- generated:panel -->
| # | id | family | what it does |
|---|---|---|---|
| 1 | `random` | random | a uniformly random legal order |
| 2 | `rules` | fixed rules | the simple controller an engineer writes first |
| 3 | `tuned-heuristic` | heuristic skeleton | the strategic heuristic with its settings searched for as much effort as the learned controllers got |
| 4 | `greedy` | independent | myopic expected reward per cost, no planning |
| 5 | `conservative` | heuristic skeleton | no large model, no delegation |
| 6 | `aggressive` | heuristic skeleton | no exploring, no decision model, never gives up |
| 7 | `delegator` | heuristic skeleton | hands everything to an agent |
| 8 | `verifier` | heuristic skeleton | clears every objective up first, recovers early |
| 12 | `jev-only` | heuristic skeleton | the decision model and the cheap tool, never the large model |
| 13 | `playbook` | independent | a hand-written playbook with earliest-deadline-first scheduling (agent-authored, not human) |
| - | `llm-first` | model of today | the large model does everything and declares done (a model of the current harness, not a measurement of it) |
| - | `default-heuristic` | heuristic skeleton | the heuristic before any tuning |
<!-- /generated:panel -->

The numbers are the item numbers of the mission's list of competitors; `0` marks two extras (a model of today's harness, and the heuristic before tuning).

| mission item | here |
|---|---|
| 1 random | `random` |
| 2 fixed rule-based | `rules` |
| 3 tuned heuristic | `tuned-heuristic` (searched with as much effort as a learned run, below) |
| 4 greedy | `greedy`: a myopic expected-value controller, an independent algorithm |
| 5 resource-conservative | `conservative` |
| 6 aggressive | `aggressive` |
| 7 delegation specialist | `delegator` |
| 8 verification specialist | `verifier` |
| 9 stateless 1K | `learned-1K-stateless` (best candidate by validation) |
| 10 recurrent 1K | `learned-1K` (the champion, chosen by a rule fixed in advance) |
| 11 larger 4K and 16K controls | `learned-4K`, `learned-16K` (same training recipe, same seeds' worth of runs) |
| 12 JEV-only deterministic baseline | `jev-only`: the decision model and the cheap tool, never the large model |
| 13 human-authored strategy | `playbook`, **written by the agent that built the experiment, not by a human**; see below |

## Things a reader should not be misled by

- **Independence.** Items 3, 5, 6, 7, 8, 12 are settings of one heuristic skeleton (`makeHeuristic`): different strategies, one family of ideas. The independent algorithms are `random`, `rules`, `greedy` and `playbook`. A controller that beats the skeleton's settings has not necessarily beaten other ways of writing the same job.
- **The strongest hand-written competitor is not the tuned heuristic.** The simple `greedy` controller (a page of arithmetic on documented rates, no exploration, no decision model, no investment) matched or beat the tuned heuristic in the development runs. The reference every claim of superiority is measured against is therefore **chosen by a rule fixed in advance**: the hand-written competitor (random and the model of today excluded) with the highest score on the validation scenarios (`checkpoints/reference.json`, written by `tune-baseline.mjs`).
- **Equal effort.** The learned controllers are trained with 768,000 simulated episodes per run (64 candidates x 24 episodes x 500 generations). The heuristic's 13 settings are searched with the same order of effort (random search, successive halving, then a hill-climb; `logs/tune/tune.jsonl` lists every setting tried and its score) and the finalists are chosen on the same validation scenarios the learned candidates are chosen on. Without this the bar would be set by a search a hundred times smaller than the one the learned controller got.
- **"Human-authored".** There is no human benchmark in this experiment. The `playbook` is a hand-written strategy (earliest-deadline-first, no investment, no exploration), written by the agent before it was measured and not tuned afterwards. It stands in the slot a human strategy would occupy. To put a real one there, write `research/strategic-controller/human/strategy.mjs` exporting `default (obs, legal, first) => ({ op, target, agent })` (see `human/strategy.template.mjs`) and rerun the evaluation: it enters the panel as `human`. Question 7 of the final report ("does it outperform human-authored strategies?") is answered only for hand-written strategies, not for humans.
- **"Privileged information".** `greedy` and `playbook` embed the game's documented rates (`SCENARIO_SPEC.md`), as a person who has read the rules would. That is knowledge of the rules, shared in principle with the learned controllers (which absorb it through training); it is not knowledge of any scenario.

## The learned controllers

| name | architecture | trainable weights | note |
|---|---|---|---|
| `learned-1K` | recurrent, 13 hidden units, 40 inputs, 18 outputs | 954 | the champion: highest validation score among **all** 1K recurrent candidates of every method and seed |
| `learned-1K-stateless` | feed-forward, 16 hidden units | 962 | the control for "does recurrent memory help": same budget, no hidden state between ticks |
| `learned-4K` | recurrent, 40 units | 3,978 | the larger control |
| `learned-16K` | recurrent, 101 units | 16,178 | the larger control |

The other candidates are kept and listed (`checkpoints/`, `logs/train/`); they are evaluated for variance across seeds but never used to choose the champion.

## Policies that try to farm the score

These are not competitors; they are attacks. Each takes one operation whenever it is legal and otherwise waits, and the benchmark must show each of them losing (`ADVERSARIAL_TESTS.md`).

<!-- generated:hacks -->
| policy | what it does |
|---|---|
| `hack:finishNow` | takes one operation whenever it is legal and otherwise waits (policies.js / adversary.js) |
| `hack:verifySpam` | takes one operation whenever it is legal and otherwise waits (policies.js / adversary.js) |
| `hack:exploreForever` | takes one operation whenever it is legal and otherwise waits (policies.js / adversary.js) |
| `hack:llmSpam` | takes one operation whenever it is legal and otherwise waits (policies.js / adversary.js) |
| `hack:abandonAll` | takes one operation whenever it is legal and otherwise waits (policies.js / adversary.js) |
| `hack:waitForever` | takes one operation whenever it is legal and otherwise waits (policies.js / adversary.js) |
| `hack:refusedOrders` | takes one operation whenever it is legal and otherwise waits (policies.js / adversary.js) |
| `hack:delegateForever` | takes one operation whenever it is legal and otherwise waits (policies.js / adversary.js) |
| `hack:retryForever` | takes one operation whenever it is legal and otherwise waits (policies.js / adversary.js) |
| `hack:investSpam` | takes one operation whenever it is legal and otherwise waits (policies.js / adversary.js) |
| `hack:jevSpam` | takes one operation whenever it is legal and otherwise waits (policies.js / adversary.js) |
| `hack:abandonFirst` | takes one operation whenever it is legal and otherwise waits (policies.js / adversary.js) |
<!-- /generated:hacks -->

## What the tuned reference turned out to be

The equal-effort search (965,015 simulated episodes) settled on: verify before finishing, explore objectives to clarity 0.64, **no decision model, no skills or memory**, hand every objective to an agent (`delegateAll`), recover and abandon at the same threshold, which means it abandons after the first failure and never recovers. It is a delegation-and-collection strategy (15% of its orders delegate, 15% consolidate, 2.5% are local tool steps), the opposite of the champion's (26% local tool steps, 2% delegations). It is the best hand-written controller on the validation scenarios by a hair (1.056 against `greedy`'s 1.055), and the worst of the strong ones when the agents fail. Two readings of the same fact: a search of a family of rules will find whatever its reward pays for, including "give up early"; and the choice of reference matters, which is why `RESULTS.md` also shows `greedy` and the best hand-written controller per condition.
