# Research: which methods, for a 1,000-parameter strategic controller

Evidence labels follow `research/full-harness/RESEARCH_REFERENCES.md`: **verified** entries are listed there with their record; anything marked **from memory** was not re-checked in this session. Nothing below was copied because it is famous; each method is judged against this environment, and the simpler alternative is named.

The question: can a policy of about 1,000 trainable parameters operate a harness whose resources are a cheap local tool, a decision model (JEV), a large model (LLM), helper agents, memory and skills, when the state is handed to it as a bounded vector? The controller is the player. JEV and the LLM are resources it may buy.

## What the environment is, in the language of the field

A partially observable, finite-horizon, multi-objective resource-allocation problem with a discrete structured action (operation, target, agent), costly information-gathering actions (explore, ask JEV), delayed and noisy outcomes (delegation, hidden defects, outages) and an asymmetric reward (a wrong finish costs more than a slow one). That makes it a POMDP (Kaelbling, Littman, Cassandra 1998; **from memory**) with options-like routines available as composite choices (Sutton, Precup, Singh 1999; **verified**). The recurrent state is a cheap way to carry a belief; whether it is needed is tested, not assumed.

## The fourteen areas, each judged

| # | Area | What it solves here | Applies? | Cost | Fits 1K? | How it is tested | Simpler thing tried first |
|---|---|---|---|---|---|---|---|
| 1 | Small recurrent / compact policies | Memory of the last outcomes in few parameters | Yes: the chosen architecture | microseconds per tick | yes (954 parameters) | 1K recurrent vs 1K stateless vs 4K vs 16K | a stateless net given a state summary |
| 2 | RL in partially observable environments | Acting on beliefs, not states | Yes, via a recurrent policy | training only | yes | held-out and shifted scenarios | feed-forward on the summary |
| 3 | Hierarchical RL / options | Reusing routines (verify, recover, delegate) | Partly: the action vocabulary already contains the routines; learning their termination is not attempted | high | open | not done | a flat policy over a rich vocabulary |
| 4 | Model-based vs model-free | Planning with a learned world model | No: the simulator is given and the policy has about 1K weights, too small to hold a world model | very high | no | not done | model-free |
| 5 | Resource allocation / scheduling | Deadlines, priorities, budgets | Yes: it is the problem; hand-written schedulers are the baselines (rules, heuristic, tuned heuristic, league) | low | yes | league and paired comparisons | the tuned heuristic |
| 6 | Multi-objective decision-making | Several objectives, one budget | Yes (levels 4 to 7) | none extra | yes | per-level results, reward components logged separately | a scalar reward with logged components |
| 7 | Multi-agent coordination | Delegation to unreliable agents | Yes (levels 5 to 7): agents are resources with hidden reliability | low | yes | delegation quality metric | always/never delegate (league) |
| 8 | Self-play / league training (AlphaStar, Vinyals et al., *Nature* 2019; **from memory**) | A diverse population of opponents so a policy does not overfit one | **Used for evaluation only**: seven specialist controllers form the league the learned policy is measured against. League *training* is not done. | high | open | paired win rates vs each specialist | evaluation league |
| 9 | Curriculum learning (Bengio et al., ICML 2009; **from memory**) | Learning easy skills first | Yes: eight levels, evolution in stages | low | yes | stage ablations are not run; only the staged result is reported | all levels at once (not compared) |
| 10 | Offline RL / imitation | Learning from logs or a teacher | Imitation (DAgger, Ross et al. 2011; **verified**) from the tuned heuristic is used; offline RL is not, because there are no real logs yet | low | yes | imitation-only vs hybrid | cloning |
| 11 | Evolution of small policies (Salimans et al. 2017, *Evolution Strategies as a Scalable Alternative to RL*; **from memory**; Cuccu et al., small Atari policies, cited in the repo's earlier notes) | A search on the true reward that needs no gradient | Yes: curriculum evolution | moderate | yes (dims 1K to 16K) | evolution from scratch vs from imitation | random search |
| 12 | Benchmarking against human operators | A real ceiling | **Not feasible here**: no human trials were run. No claim about humans is made. | n/a | n/a | n/a | the tuned hand-written controller stands in as the strongest *scripted* operator |
| 13 | Learning when to ask for help (selective classification, Geifman and El-Yaniv 2017; **verified**; learning to defer, Madras et al. 2018; **from memory**) | When to call JEV or the LLM versus act | Yes: the same decision as every other resource choice, priced by the reward | none extra | yes | token use, LLM-on-routine count, JEV use | never/always call |
| 14 | Learned stopping and verification | When to declare done | Yes: `verify` and `finish` are operations; the reward separates verified, unverified and wrong finishes | none extra | yes | verification rate, wrong rate, hack policies | always verify |

## Method decision

Three methods are trained and compared on the same footing, then combined, in this order (simplest first):

1. **Imitation of a tuned hand-written controller** (DAgger, label smoothing). Gives a sound starting point and a measure of what the observation and a 1K network can express at all. Capacity was not the limit; a missing observation (`known`, whether JEV had examined an objective) was, found when the 1K net abandoned 43 objectives the teacher abandoned 6 of (see `experiment-results.md`).
2. **Evolution on the game's reward**, in curriculum stages, from the imitated weights or from scratch. A gradient-free search is the right first tool for a non-differentiable score with a discrete decoder, and it scales across 1K, 4K and 16K without changing code.
3. **REINFORCE** (Williams 1992; **from memory**) with a per-level normalised baseline, from the evolved weights or from scratch. A policy gradient uses the per-tick reward components that evolution throws away.

Hybrid = imitation, then evolution, then REINFORCE. PPO, actor-critic, model-based planning, offline RL and league training were not tried; the reasons are in the table (no logs, no room for a model, or no evidence yet that the simpler methods are the limit).

## What would change the plan

- If imitation alone matched the hybrid, the extra stages would be dropped (reported either way).
- If the 4K and 16K controllers were no better than the 1K, capacity is not the limit and the work moves to observation and reward (the recommended order of suspicion in the brief: observation, action space, reward, training, then size).
- Anything that scores well only on the simulator's own training distribution is not evidence; the unseen level (level 8) and the shifted split exist to catch it.
