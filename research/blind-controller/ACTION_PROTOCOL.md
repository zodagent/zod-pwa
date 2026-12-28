# Action protocol (version 1)

An order is `{ op, target, agent }`: one of 16 operations, an objective slot (0 to 2) where the operation has a target, a helper agent (0 or 1) where it has one. The network has 21 outputs in three heads (operation, target, agent), each a softmax over the entries the harness lists as **legal**; the null order is `wait`; "choice" is the argmax of each head and "ranking" is the scores in order. The trusted runtime checks every order again; the controller has no way to execute anything itself.

<!-- generated:ops -->
| order | target | agent | precondition | effect | price | what the controller observes |
|---|---|---|---|---|---|---|
| `wait` |  |  | always | time passes | free | nothing |
| `tool` | slot |  | the objective is open, idle, unfinished, the tool is up | one unit of work with the kind's chance; may hide a defect | no tokens; 0.02 context | success or failure, at once |
| `fast` | slot |  | as tool, plus the tokens | as tool, with a fast model's chance | 0.12 tokens; 0.04 context | success or failure, at once |
| `strong` | slot |  | as tool, plus quota, context under 0.95 and the tokens | high chance, defect-poor; the result ARRIVES LATER (2 ticks) | 1.0 tokens; 0.12 context; one quota unit | the outcome shows when it arrives |
| `agent` | slot | agent | as tool, plus a free agent | an agent works asynchronously (2 + work ticks); its reliability is hidden | 0.2 tokens | the outcome shows when it arrives |
| `verify` | slot |  | the objective is finished, idle, not yet verified | finds a hidden defect 90% of the time (reopening the work); can miss | 0.12 tokens | pass or fail, at once |
| `recover` |  |  | some machine is down | 60%: clears every outage | 0.05 tokens | machines up again, or not |
| `compact` |  |  | context above 0.3 | context -0.4 | 0.08 tokens | context lower |
| `finish` | slot |  | finished, idle, not a sub-task | completes it: points now; a hidden defect comes back 3 ticks later as a bounce | free | points, and perhaps a bounce |
| `stop` | slot |  | any objective | gives it up for a small cost; cancels what is in flight for it | free | the objective is gone |
| `learn_skill` | slot |  | no skill for this class | cheap machines work better and leave fewer defects on this class | 0.6 tokens | the skill flag |
| `decompose` | slot |  | idle, unfinished, a free slot | splits remaining work into sub-tasks; an objective with one unit of work cannot be split (the order fails and costs) | 0.1 tokens | sub-tasks appear, or a failure |
| `cache_store` | slot |  | finished, idle | keeps the result for tasks with the same key | 0.05 tokens | the key is kept |
| `cache_reuse` | slot |  | a kept result exists for this key, no progress yet | 95%: the work is done at once (small defect risk) | 0.02 tokens | progress, or a failure |
| `routine` | slot |  | a free routine slot (or one running for this class) | starts (or stops) a routine: later tasks of this class are tried automatically, at an upkeep cost | 0.5 tokens to start; 0.015 a tick | tasks handled without a slot |
| `ask_person` | slot |  | idle, questions left (3 an episode) | after 3 ticks: an impossible task is closed; a finished one is checked for certain; otherwise it is confirmed possible | 0.8 tokens | the answer arrives later |
<!-- /generated:ops -->

## Defined rejection

An order that is not legal (out of range, NaN, null, an operation the level does not offer, a target the state does not allow, tokens the order cannot pay for) is **refused**: it changes nothing but its own cost (0.3 points and a tick), and the refusal is reported back as `lastInvalid`. A test proves a refused order is exactly a wait that costs 0.3, for every possible `(operation, target, agent)` including out-of-range ones.

## What "legal" can leak, and what it does not

The legal list is observable by design ("available actions"). It depends only on observable state (open, idle, finished as reported by progress, tokens, quota, machines up, free slots, free agents) with two deliberate exceptions that are consequences, not information: a split of an objective that has only one unit of work is legal but **fails** (the controller finds out by paying), and the person's answer arrives later.
