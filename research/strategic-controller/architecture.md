# Architecture and data flow

## Roles

| Role | What it is | Never |
|---|---|---|
| **The player** | A recurrent policy of at most 1,000 trainable parameters. It reads a fixed vector of 40 numbers and answers with an order (operation, target objective, agent). | read text, run anything, change its weights, widen its permissions |
| **JEV** | A decision model the player may buy (`use_jev`): cheap, reveals what kind of objective something is and whether it can be done. Its `CHOICE` / `RANKING` / `NULL` interface is untouched. | own the loop |
| **LLM** | A semantic and reasoning resource the player may buy (`use_llm`): strong, expensive, unavailable during outages, blocked when the context is full. | be called by reflex |
| **The runtime** | Ordinary code between the order and the world: schema check, legality, permissions, resource limits, evidence rule, rate limits, watchdog, approvals. | take the policy's word for anything |

```
 harness state ──► snapshot (named numbers) ──► encode (bounded, versioned) ──► policy ──► order
       ▲                                                                                     │
       │                                          legal list (harness) ──► authorize ◄───────┘
       │                                                                        │
       └──────── result, cost, new state ◄────────── executor ◄── ok ──────────┘
                                                              └── refused / held (approval) ──► fed back as lastInvalid
```

## Contracts (all in `src/client/runtime/micro/strategy/schema.js`)

- **Observation v1**: 40 numbers with documented bounds (15 global, 8 per objective slot over 3 slots, +1). Clamped; a non-finite value becomes 0; `checkObservation` verifies a vector. The simulator and the production mapper (`viewFromRun`) both build snapshots by name and go through the same `encode`.
- **Action v1**: 13 operations with stable ids (`explore`, `execute`, `use_llm`, `use_jev`, `delegate`, `verify`, `recover`, `skill`, `memory`, `consolidate`, `wait`, `finish`, `abandon`). The output is three softmaxes (operation, target slot, agent) over the legal entries only, so the network cannot emit an order the harness refuses.
- **Reward v1**: ten separately logged components (verified success, unverified, wrong, failed, partial, abandon right, abandon wrong, tokens, time, invalid), so a score can always be taken apart.

## Training is separate from production

`learn.js`, `bench.js`, the lab and the simulator are the training and evaluation side; none of it is imported by the runtime. The runtime needs `schema.js`, `net-policy.js`, `net.js` and a weight vector. Weights are versioned artifacts; a candidate is promoted only by an explicit step after it beats its baseline on validation and test scenarios. Nothing rewrites weights while the controller runs. Experience is collected into decision records offline; training happens offline; promotion is a person's decision.

## The simulator is a game with consequences

Resources: tokens, time, context, helper agents. Every operation has a price. Information is partial: an objective's kind is a noisy hint until JEV examines it; tool outages are invisible except through failures; helper reliability is learned from outcomes. Investments pay later: a skill makes a recurring kind of work cheap, a memory note makes the next objective of that kind clearer. Finishing without checking is a gamble the reward prices; giving up an impossible objective is rewarded; giving up a possible one is not. Three random streams (world, action outcomes, observation noise) keep comparisons fair: every controller faces the same arrivals, outages and changes.

## The eight levels

1 survival and efficiency · 2 which resource · 3 failure recovery · 4 several objectives with priorities, deadlines, dependencies · 5 delegation · 6 long-running (arrivals, memory, skills, changing requirements) · 7 contested (shared token pool drains) · 8 unseen (parameters drawn from outside the training ranges). Scenarios are split by seed (mod 3: train, validation, test); the generator refuses a mismatched seed.
