// ── Experience: every decision with what came of it, for building a benchmark and, later, training data ────────────
// state/experience/<day>.jsonl, one line per decision. Recording is not learning: nothing here changes behaviour.
import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

export function experienceWriter(dir) {
  mkdirSync(dir, { recursive: true })
  return (entry) => {
    const day = new Date().toISOString().slice(0, 10)
    try {
      appendFileSync(join(dir, `${day}.jsonl`), `${JSON.stringify({ t: Date.now(), ...entry })}\n`)
    } catch {
      /* experience is a record, never a reason to stop a run */
    }
  }
}
