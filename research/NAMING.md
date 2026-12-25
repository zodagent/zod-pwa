# Naming the three layers: Zod System 1, 2 and 3

Why the chat's labels read "Zod System 1 / 2 / 3", what the names borrow from, and where the borrowing stops.

## Where "System 1" and "System 2" come from

- **Dual-process theory.** The idea that thinking runs in two modes predates the labels; Stanovich and West introduced the
  terms *System 1* and *System 2*, and Kahneman popularised them in *Thinking, Fast and Slow* (2011). System 1 is fast, automatic and
  intuitive, built from experience; System 2 is slow, effortful and deliberate.
- **The labels are contested.** Stanovich himself later preferred *Type 1 / Type 2 processing*, because there is no single "System 1": the
  term lumps many different processes together. Here the names are an analogy for a division of labour in software, not a claim about brains.
- **In AI.** IBM's SOFAI architecture ("Slow and Fast AI", *npj Artificial Intelligence*, 2025) has fast System 1 solvers that act on past
  experience without reasoning step by step, slower System 2 solvers that reason and search, and a **metacognitive agent** that watches and
  decides which of them handles a problem (and that lets repeated System 2 work move into System 1 over time).
- **"System 0" already means something else.** Chiriatti et al. (*Nature Human Behaviour*, 2024) use System 0 for AI as an external cognitive
  extension that precedes Systems 1 and 2. Reusing that name for a small on-device network would mislead, so it is not used here.

## The names used in Zod

System 1 and System 2 are other people's models, so the chat shows them by their own names (`System 1 · typesafe/jev-1.16`, `System 2 · openrouter/free`), with no Zod on
them; the hub stamps the reply's real model names on each decision row. Only System 3 is Zod's own model, so only it carries the Zod name and a version
(`Zod System 3 · v e250e613`: the first eight characters of its weights' hash, with the observation mapping version in its card).

| Name | What it is in Zod | Why the name fits | Where it does not |
|---|---|---|---|
| **System 1** | the decision model (`typesafe/jev-...`, an API) | fast, learned from experience, answers in typed choices rather than prose | it is a hosted model, not "intuition"; it can be wrong with confidence |
| **System 2** | the chat model (an LLM) | slow, deliberate, writes language and drafts tool arguments (17-30 s of a 97 s run) | it is not always careful: it also answers fast and loosely |
| **Zod System 3** | the 1,420-weight network on this device | SOFAI's metacognitive role: it does not do the work, it watches the state and chooses whether to carry on, hand a step to System 2, or (behind a separate switch) end the run | today it only observes (shadow) unless "model in charge" is on; its safety is not proven |

Colours in the chat: System 1 violet, System 2 amber, System 3 teal, all muted.

## Sources

- Dual process theory: https://en.wikipedia.org/wiki/Dual_process_theory
- Kahneman excerpt, *Thinking, Fast and Slow*: https://www.scientificamerican.com/article/kahneman-excerpt-thinking-fast-and-slow
- Fast, slow and metacognitive thinking in AI (SOFAI): https://cacm.acm.org/research/thinking-fast-and-slow-in-human-and-machine-intelligence and https://ar5iv.labs.arxiv.org/html/2110.01834
- System 0 (Chiriatti et al., 2024): https://arxiv.org/abs/2506.14376

The web search that backed this note returned secondary summaries (and, for the exact wording of the 2024 paper, no primary text); read the originals before quoting.
