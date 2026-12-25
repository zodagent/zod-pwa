# References, evidence and negative results

Honesty rules for this file: **Verified** means the arXiv/conference record was found by search in this session and the authors, title, venue and main claim match what is said below. **From memory** means I am confident of the paper but did not re-check it here; check before relying on it. I read the abstracts or search summaries, not the full text of any paper; where a claim depends on details inside a paper, it is marked. Two of the brief's six starting points were slightly different from how they were described (see the notes).

## A. The six starting points in the brief

| Reference | Status | What it is, and what Zod takes from it |
|---|---|---|
| **MemTool: Optimizing Short-Term Memory Management for Dynamic Tool Calling in LLM Agent Multi-Turn Conversations**, Lumer et al., arXiv [2507.21428](https://arxiv.org/abs/2507.21428), Jul 2025 | Verified | Three modes (autonomous, workflow, hybrid) for letting an agent swap tools or MCP server contexts in and out of its window; 13+ LLMs on the ScaleMCP benchmark over 100+ interactions. **Negative result for small models:** reasoning LLMs reach 90 to 94% tool-removal efficiency in autonomous mode, medium-sized models 0 to 60%. Taken: retrieval-then-score for tools, and the finding that autonomous context management needs a capable model, so keep a code-managed mode. |
| **State and Memory is All You Need for Robust and Reliable AI Agents** (SciBORG), Muhoberac et al., arXiv [2507.00081](https://arxiv.org/abs/2507.00081), Jun 2025 | Verified; **title in the brief was shortened** | A modular framework for scientific-research agents built from source documentation, with finite-state-automata memory for state tracking; tested on lab hardware and PubChem retrieval. Taken: explicit task state helps continuity. Limit: evidence is from laboratory automation, and I did not read the full text. |
| **Architectural Design Decisions in AI Agent Harnesses**, Hu Wei, arXiv [2604.18071](https://arxiv.org/abs/2604.18071), Apr 2026 | Verified | Source-grounded study of 70 public agent systems; five dimensions (including subagent architecture, context management, tool systems, safety); choices cluster into bundles; no single best pattern. Taken: the checklist of design axes; Zod is inside the normal range, none is proven best. |
| **ActPlane: Programmable OS-Level Policy Enforcement for Agent Harnesses**, Zheng et al., arXiv [2606.25189](https://arxiv.org/abs/2606.25189), Jun 2026 | Verified | Information-flow policy DSL compiled to eBPF, loaded by a privileged process before the agent starts, enforced over the agent's whole process tree including subprocesses and shell wrappers; reported 1.9 to 8.4% overhead. Secondary summaries report 74% of unsafe outcomes blocked on OpenAgentSafety (78 of 106); **I could not check that against the paper itself.** Taken: the independent-enforcement design for the daemon. |
| **Soteria: Formally Verified Planning with Runtime Enforcement for Safe LLM Agents**, He, Desai, Malik, Gupta, arXiv [2611.17880](https://arxiv.org/pdf/2611.17880), NeurIPS 2026 (oral) | Verified; **the brief said Princeton, which I could not confirm** | Plans are verified against specifications (temporal, relational, value-flow) before any tool runs; a runtime monitor blocks violations. Stated limits: specifications come from LLM-assisted autoformalisation plus manual validation; verification assumes accurate tool contracts; planning-time token overhead. Taken: plan verification before execution for the authority layer. |
| Survey on LLM autonomous agent architectures, Springer *Artificial Intelligence Review* (link in the brief: `10.1007/s10462-025-11471-9`) | **Not opened** | Listed as a starting point; I did not read it. Do not rely on any claim attributed to it in these documents (none is). |

## B. Verified classical and ML references used

| Reference | Used for |
|---|---|
| Yao et al., **ReAct: Synergizing Reasoning and Acting in Language Models**, ICLR 2023, arXiv [2210.03629](https://arxiv.org/abs/2210.03629) | baseline pattern; interleaved reasoning and acting |
| Sutton, Precup, Singh, **Between MDPs and Semi-MDPs**, *Artificial Intelligence* 112 (1999), 181–211 | options and temporal abstraction |
| Bacon, Harb, Precup, **The Option-Critic Architecture**, AAAI 2017, arXiv [1609.05140](https://arxiv.org/abs/1609.05140) | learning options and terminations (deferred) |
| Ross, Gordon, Bagnell, **A Reduction of Imitation Learning and Structured Prediction to No-Regret Online Learning** (DAgger), AISTATS 2011, arXiv [1011.0686](https://arxiv.org/abs/1011.0686) | cloning the decision model without compounding error |
| Langosco et al., **Goal Misgeneralization in Deep Reinforcement Learning**, ICML 2022, arXiv [2105.14111](https://arxiv.org/abs/2105.14111) | capabilities generalise while goals do not; diverse training helps |
| Dulac-Arnold et al., **Deep Reinforcement Learning in Large Discrete Action Spaces**, arXiv [1512.07679](https://arxiv.org/abs/1512.07679) | action embeddings for large or changing action sets (candidate scoring) |
| Kumar et al., **Conservative Q-Learning for Offline Reinforcement Learning**, NeurIPS 2020, arXiv [2006.04779](https://arxiv.org/abs/2006.04779) | offline learning that does not invent behaviour |
| Dudík, Langford, Li, **Doubly Robust Policy Evaluation and Learning**, ICML 2011, arXiv [1103.4601](https://arxiv.org/abs/1103.4601) | counterfactual evaluation of a candidate policy from logged decisions |
| Achiam, Held, Tamar, Abbeel, **Constrained Policy Optimization**, ICML 2017, arXiv [1705.10528](https://arxiv.org/abs/1705.10528) | constrained RL; constraints versus prices |
| Christiano et al., **Deep Reinforcement Learning from Human Preferences**, NeurIPS 2017, arXiv [1706.03741](https://arxiv.org/abs/1706.03741) | preference-based rewards |
| Geifman, El-Yaniv, **Selective Classification for Deep Neural Networks**, NeurIPS 2017, arXiv [1705.08500](https://arxiv.org/abs/1705.08500) | risk-coverage trade-off for abstention |
| Schrittwieser et al., **Mastering Atari, Go, Chess and Shogi by Planning with a Learned Model** (MuZero), *Nature* 588 (2020), arXiv [1911.08265](https://arxiv.org/abs/1911.08265) | learned models that predict what matters for planning |
| Yang et al., **SWE-agent: Agent-Computer Interfaces Enable Automated Software Engineering**, NeurIPS 2024, arXiv [2405.15793](https://arxiv.org/abs/2405.15793) | interface design for agents |
| Wang et al., **AgentSpec: Customizable Runtime Enforcement for Safe and Reliable LLM Agents**, ICSE 2026, arXiv [2503.18666](https://arxiv.org/abs/2503.18666) | runtime rules with triggers, predicates and enforcement actions |
| Wang et al., **Voyager: An Open-Ended Embodied Agent with Large Language Models**, NeurIPS 2023, arXiv [2305.16291](https://arxiv.org/abs/2305.16291) | skill library, automatic curriculum (note: the abstract and the NeurIPS page give different headline ratios, 3.3x and 3.1x) |
| Ahn et al., **Do As I Can, Not As I Say** (SayCan), CoRL 2022, arXiv [2204.01691](https://arxiv.org/abs/2204.01691) | a language model proposes, a learned value function grounds ("can") |

## C. From memory, not re-verified here

Check these before citing.
- Hafner et al., *Dream to Control* (Dreamer), 2019/2020: a world model learned from experience for planning in latent space.
- Chen et al., *Decision Transformer*, 2021, arXiv 2106.01345.
- Vezhnevets et al., *FeUdal Networks for Hierarchical Reinforcement Learning*, 2017, arXiv 1703.01161.
- Shinn et al., *Reflexion*, 2023, arXiv 2303.11366.
- Schick et al., *Toolformer*, 2023, arXiv 2302.04761; Patil et al., *Gorilla*, 2023, arXiv 2305.15334; Qin et al., *ToolLLM*, 2023, arXiv 2307.16789 (tool selection and retrieval).
- Bengio, Louradour, Collobert, Weston, *Curriculum Learning*, ICML 2009.
- Guo et al., *On Calibration of Modern Neural Networks*, ICML 2017, arXiv 1706.04599.
- Hinton, Vinyals, Dean, *Distilling the Knowledge in a Neural Network*, 2015, arXiv 1503.02531.
- Kaelbling, Littman, Cassandra, *Planning and Acting in Partially Observable Stochastic Domains*, *Artificial Intelligence* 101 (1998).
- Brooks, *A Robust Layered Control System for a Mobile Robot*, 1986 (subsumption; reflex-like layering); Erman et al., *The Hearsay-II Speech-Understanding System*, 1980 (blackboard).
- Friston, *The free-energy principle: a unified brain theory?*, *Nature Reviews Neuroscience* 11 (2010) (active inference).
- Krakovna et al., *Specification gaming: the flip side of AI ingenuity*, DeepMind, 2020 (examples of specification gaming).
- Altman, *Constrained Markov Decision Processes*, 1999.

## D. Repositories and implementations

I found by search, but did not clone or run: a repository describing ActPlane integration with coding-agent hooks (`eunomia-bpf/actplane`, surfaced by a third-party index), and the open-sourced AgentSpec code (linked from its paper). For SWE-agent the paper points to the project's own repository; the search surfaced only forks, so I cite the paper rather than a URL. No repository was audited here. The agent-harness landscape I know from memory (OpenHands, Aider, LangGraph, Claude Code, Codex CLI) was not re-inspected in this session and nothing in these documents depends on a detail of them.

## E. Negative and cautionary results collected

From the literature (verified): medium-sized models cannot reliably manage tool context autonomously (MemTool); capability can generalise while the goal does not (Langosco et al.); specifications for verified planning are still LLM-assisted and manually validated, and rely on accurate tool contracts (Soteria); design choices in real harnesses cluster and no best pattern has emerged (Architectural Design Decisions).

From this repository (`research/`):
1. First frozen network's gate was **vacuous** (asked about everything; cost exactly 120; 11 of 14 "proofs"); fixed by an opposite obligation; the corrected gate has 0 of 14 complete proofs (`README.md`, `SCORING-LEDGER.md`).
2. **Three exploits** found by the network in the score: dropping messages, "mark all read", cutting healthy runs short (`EXPLOITS.md`).
3. The unified network **lost the queue and bell** (161 against 148) while winning overall (`QUEUE-BELL-AUDIT.md`).
4. The step network **cannot choose "finish"** on real states: no completion signal (`OBSERVATION-AUDIT.md`).
5. **Reuse**, round 1: reused an always-changing tool on every call on an unseen family (487.5 against 236.0); round 2: collapsed to "always run again" in every seed; round 3: beat both baselines on cost but missed the per-family limit set beforehand and wanted 2.41 kernel violations per task on an unseen changing tool; round 4 passed a new rule on new families, narrowly, and is worse than always running at a wrong-reuse price of 120 (`REUSE.md`).
6. "Ask" the decision model is a **cheap oracle** in a naive cost model; the first network learned to ask on half of all points and judged nothing.
7. The earlier "180 real notes" in an outside review were scripted fake runs, not real use (`PROGRAMME.md`).

## F. Internal sources this work rests on

`src/client/runtime/browser-hub/{harness,decide,plans,planner,parts,jev-plan,compress,budget,requester,routines,policy-host,policy-state,traces,chat,agent-tools,self,zod-tools,library,provider}.js`; `src/client/runtime/micro/{decision,net,unified,unified-infer,verify,guarded,gate,world,knobs,mechanism,session,reflexes,nervous,pulse,reuse-infer,reuse-world}.js`; `research/{README,PROGRAMME,SCORING-LEDGER,EXPLOITS,OBSERVATION-AUDIT,QUEUE-BELL-AUDIT,REUSE}.md`.
