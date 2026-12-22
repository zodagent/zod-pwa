// ── The effect record, kept where every thread and the window can read it ──────────────────────────────────────────────────────
// A chat runs in a worker and the window asks the hub, so what each capability call did is written to the shared store as it
// happens (the last 200, newest last) and read from there. This is the timeline's data: what ran, by whom (person, agent, routine,
// mcp), why, how it ended. The operational event ledger (events/capture.js) keeps its own privacy-minded record of runs, changes and
// approvals; this one is the per-call view and holds no result text, only what a call said about itself.
import { statePath } from '../core/data-root.js'
import { appendLine, readText, withLock, writeAtomic } from '../core/files.js'
import { registry } from './bridge.js'

// state/effects.jsonl: one line per call, oldest first; a call adds a line, and the file is cut back to the last KEEP now and then
const FILE = () => statePath('effects.jsonl')
const KEEP = 200

const read = () =>
  (readText(FILE()) || '')
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l)
      } catch {
        return null
      }
    })
    .filter(Boolean)

/** The effects so far, oldest first. */
export const readEffects = (limit = 50) => read().slice(-limit)

// small enough to keep: the call, who made it, how it went; never the result
const slim = (e) => ({
  at: e.at,
  capability: e.capability,
  source: e.source,
  status: e.status,
  reason: e.reason ? String(e.reason).slice(0, 120) : undefined,
  approvedBy: e.approvedBy || undefined,
  error: e.error ? String(e.error).slice(0, 200) : undefined,
  ms: e.ms ?? undefined,
  untrusted: e.untrusted || undefined,
})

let started = false
/** Keep every effect of this process in the shared store. Safe to call twice. */
export function startEffectStore(reg = registry) {
  if (started) return
  started = true
  reg.onEffect((e) => {
    try {
      appendLine(FILE(), JSON.stringify(slim(e)))
      const all = read()
      if (all.length > KEEP * 1.5)
        withLock('effects', () =>
          writeAtomic(
            FILE(),
            `${read()
              .slice(-KEEP)
              .map((x) => JSON.stringify(x))
              .join('\n')}\n`,
          ),
        )
    } catch {
      /* the record never stops a call */
    }
  })
}
