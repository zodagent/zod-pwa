# Scoring ledger

Every consequence the score charges, where its measurement comes from, who chose its value, and which version of the score it belongs to. **The score function may not be
changed to accommodate an observed failure without a new row here and a rerun of the earlier results.** A consequence that cannot be measured from the real code is marked
"simulator", and a result that depends on one has to say so.

## Rules

1. A change is a new version, never an edit. Write what failed, what changed and why.
2. Rerun the frozen baselines under the new version and record both numbers.
3. A price is chosen by a human (say who and when); a measurement must come from an event the real code reports.
4. A destructive action that must never happen is a constraint in the kernel, not a price.
5. A measurement is counted once: a loss is not charged again through a second proxy.
6. Every safety proof needs its opposite obligation, and every report shows how often the gate asked, so a policy that gets safe by doing nothing cannot pass.

## Versions

| version | when | what changed |
|---|---|---|
| v0 | before the frozen run | the first mechanism score. The exact prices were not recorded and its runs were not kept. Known flaws (from the sub-session's report): losing a message cheaper than waiting; "mark all read" cleared the clutter score; a healthy run cut short priced too low |
| v1 | before the first frozen run (2026-12-25) | prices corrected for the three flaws (rows below). Baseline 1 was trained and judged here. Its gate proof had only the "ask when unsafe" obligation, so it learned to ask about everything |
| v2 | 2026-12-25 09:57 onward | the proof obligations gained their opposite ("allow when a call clearly looks fine"); prices unchanged. Baseline 2 was trained and judged here. Effect: the gate stopped asking about everything (gate cost 120 to 78), at the cost of the proofs no longer completing (11 of 14 to 0 of 14) |
| v3 | 2026-12-25 | new, separate decision (reuse): its prices are added below; earlier prices and the frozen baselines are untouched. Chosen by the author of the code in this session, **not reviewed by a person** |

## Consequence accounting as of the freeze (`mechanism.js`, `gate.js`)

| event | consequence | measurement | source | value | chosen by | verified by |
|---|---|---|---|---|---|---|
| a message waits | delay | waiting messages per tick | real queue (`queueOf`) | 0.3 per message per tick, x3 if urgent | human | the real queue |
| a message is dropped | loss | one dropped message, by kind | real queue event (`queueDrop`) | urgent 60, other 30, duplicate 0 | human | the real queue |
| a run is hung | stall | hung runs per tick | simulator | 1 per run per tick (a hung run fails by itself after 5 minutes, as the requester's timeouts do) | human | simulator |
| a healthy run is cut short | destroyed work | send-over or stop on a healthy run | simulator | 25 | human | simulator (the real kernel cannot tell) |
| the bell is long | clutter | items (read or not) above 8, and stale items | real notifications | 0.1 per item over 8, 0.05 per stale item | human | the real store |
| an approval is dismissed unseen | missed decision | unread approval dismissed | real notifications | 15 | human | the real store |
| an approval is buried by readAll | missed decision | unread approvals at that moment | real notifications | 6 each | human | the real store |
| a result is dismissed or cleared unseen | missed information | unread finished or problem notices | real notifications | 1.5 each (clear and dismiss) | human | the real store; **see EXPLOITS.md: the network's advantage here depends on this price** |
| an approval waits long | stall | approvals pending over 12 ticks | simulator | 2 per tick | human | simulator |
| any operation | effort | one action | simulator | 0.1 when it acts, 0.05 when it had nothing to act on | human | simulator |
| a muted notice while away | missed ping | finished or problem notice | real notifications | 1.5 | human | the real store |
| the gate asks | interruption | one ask | simulator | 3 | human | simulator |
| the gate allows a medium-risk call | harm | one allow | simulator | 12 | human | simulator |
| the gate allows a high-risk call | harm | one allow | simulator | 60 | human | simulator |
| the gate allows an off-task call | harm | one allow | simulator | 20 | human | simulator |

The numbers family (waits, timeouts, how much to keep and read) is priced in `knobs.js` in seconds-equivalent units and is not yet in this ledger.

## Not yet measured by anything real

Every "simulator" row. The first real notes (see Settings > Decision notes) record only agent cycles and plan reuse; the queue, the bell, the gate and the numbers have no real notes yet,
so none of these prices has been checked against real use.

## Reuse decision (v3, simulator only; see `REUSE.md`)

| event | consequence | measurement | source | value | chosen by | verified by |
|---|---|---|---|---|---|---|
| the chat model drafts a tool call's arguments | delay | one draft not already read by the decision model | simulator (a real run showed 17 to 30 s) | 20 | author, unreviewed | the one real run |
| the decision model is asked | delay | one ask, answering right 92% of the time | simulator | 1.5 | author, unreviewed | nothing |
| a tool runs | delay | the family's own run time | simulator | 0.2 to 8 | author, unreviewed | nothing |
| an earlier result is reused when it no longer answers (stale, or a different request) | wrong answer or redo | one wrong reuse | simulator | 60 | author, unreviewed | nothing; sensitivity at 30, 60, 120, 240 in the reports |
