# Queue and bell audit: why the corrected network is worse than today's rules there

The corrected network (baseline 2) wins overall but loses on Zod's real queue and bell: queue-and-bell cost 161 against 148 for today's rules (lab figures, 200 episodes). This audit runs the real queue and bell
code (`mechanism-breakdown.mjs` in each baseline folder, 100 episodes, the lab's test seeds) for today's rule, the hand-written rules and each network, and lists every cost component.
Output: `ulp-baseline-1/mechanism-breakdown.txt` and `ulp-baseline-2/mechanism-breakdown.txt`. (At 100 episodes today's rule costs 154.7 rather than 148; the picture is the same.)

## Where the loss is

| per episode | today | hand rules | baseline 1 | baseline 2 |
|---|---|---|---|---|
| total cost | 154.7 | 134.2 | **144.1** | **170.2** |
| message delay | 90.9 | 85.8 | 72.1 | **133.8** |
| bell clutter | 30.4 | 18.4 | 9.1 | 7.5 |
| hung runs | 25.5 | 20.4 | 13.8 | 16.7 |
| waiting messages sent | 5.0 | 5.0 | 3.8 | **1.2** |
| messages still waiting at the end | 3.5 | 3.3 | 3.7 | **5.7** |

Baseline 2 is *better* than today on clutter and hung runs and **much worse on delay**: it hardly sends the messages waiting in the queue. It learned to keep the bell clean and left the queue undrained, losing the
simple rule "send a waiting message when its chat is free".

## What it is not

It is not a limit of the queue task for a small network. Baseline 1, with the same architecture, the same weights count and the same seeds, **kept draining the queue** (3.8 sends, delay 72, total 144 against
today's 155). The only thing that changed between the two was the gate's training: baseline 2 was retrained with an extra proof obligation so that the gate would stop asking about everything.
The sub-session also trained the queue and bell **alone**, with a 408-weight network (its report: cost 109 against 129 for the hand rules and 151 for today; its own seeds and episodes, so not
directly comparable to the table above).

## Reading

The most likely explanation is **interference between families in the shared network**: when one family's objective became harder, another family's behaviour degraded. This is a hypothesis, supported
by the baseline 1 against baseline 2 comparison and the specialist result, not proven. A test that would settle it: retrain baseline 2 with the queue and bell weighted up, or with more hidden units, and
see whether delay recovers without the gate regressing.

## What follows

- **Per-domain gates are necessary.** A network that wins overall can lose a domain outright, and which domain it loses can change when an unrelated domain is retrained.
- **Until a network beats the rules on the queue and bell, that family stays with the rules** (as built: the queue and bell are not routed through the host).
- The aggregate score hid this. Every report should list the four families separately.
