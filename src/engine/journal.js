// ── The journal: what the engine did, one JSON line at a time ───────────────────────────────────────────────────────
// <dir>/<run>.jsonl, append only. A line is committed when its newline is on disk (fsync after every append), so a crash leaves every
// complete line and at most one torn last line, which a reader skips and the next append starts after. One process owns the folder.
// Entry kinds: open, message, decide, act, result, approval, memo, compress, final. `seq` counts up from 1 per run.
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'

const safe = (run) =>
  String(run)
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .slice(0, 120)

export function openJournal(dir) {
  mkdirSync(dir, { recursive: true })
  const seqs = new Map()
  const file = (run) => join(dir, `${safe(run)}.jsonl`)

  function read(run) {
    const path = file(run)
    if (!existsSync(path)) return []
    const out = []
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      if (!line) continue
      try {
        out.push(JSON.parse(line))
      } catch {
        /* a torn line from a crash: not committed */
      }
    }
    return out
  }

  function append(run, entry) {
    const path = file(run)
    let seq = seqs.get(run)
    if (seq === undefined) seq = read(run).at(-1)?.seq || 0
    seq += 1
    seqs.set(run, seq)
    const full = { seq, t: Date.now(), ...entry }
    const fd = openSync(path, 'a')
    try {
      // a previous crash may have left a line without its newline: end it first so this entry starts on its own line
      const bytes = readFileSync(path)
      if (bytes.length && bytes.at(-1) !== 0x0a) writeSync(fd, '\n')
      writeSync(fd, `${JSON.stringify(full)}\n`)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    return full
  }

  /** The runs that have a journal, and whether each ended (its last entry is `final`). */
  function runs() {
    return readdirSync(dir)
      .filter((n) => n.endsWith('.jsonl'))
      .map((n) => n.slice(0, -6))
      .map((run) => ({ run, entries: read(run) }))
      .map(({ run, entries }) => ({ run, ended: entries.at(-1)?.kind === 'final', last: entries.at(-1) || null }))
  }

  return { dir, read, append, runs, file }
}
