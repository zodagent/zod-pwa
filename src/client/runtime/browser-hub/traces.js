// Numeric traces of what the harness decides, kept on this device only, so a small policy can be trained on real outcomes and judged against today's fixed
// numbers (the lab replays them). A row holds numbers and nothing else: any text, key or object is dropped before it is written, so a trace cannot carry
// what the person typed, a file name or a secret. A ring of the latest rows is kept (CAP); `traces: false` in the settings stops it.
import { runKey } from './outcomes.js'

const FILE = 'traces/rows.json'
const CAP = 1500
const FLUSH_AT = 25
const OPS = { call: 0, answer: 1, ask: 2, plan: 3, defer: 4, wait: 5, switch: 6 }

/** Numbers and booleans only. */
export function numeric(row) {
  const out = {}
  for (const [k, v] of Object.entries(row)) {
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.round(v * 1000) / 1000
    else if (typeof v === 'boolean') out[k] = v ? 1 : 0
  }
  return out
}

export function createTraces({ files, getSettings, now = Date.now }) {
  let buf = []
  let chain = Promise.resolve()
  const on = () => getSettings().traces !== false

  const flush = () => {
    chain = chain.then(async () => {
      if (!buf.length) return
      const take = buf
      buf = []
      try {
        const old = JSON.parse((await files.read(FILE)) || '[]')
        await files.write(FILE, JSON.stringify(old.concat(take).slice(-CAP)))
      } catch {} // a trace that cannot be kept is not worth a failed run
    })
    return chain
  }

  return {
    /** One row of numbers: `kind` says what was decided (it is the only text kept, and it is ours, never the person's). */
    record(kind, row) {
      if (!on()) return
      buf.push({ k: String(kind).slice(0, 24), t: now(), ...numeric(row) })
      // a cycle that is not another tool call ends the run's loop: keep what it noted now, not when the page closes
      if (buf.length >= FLUSH_AT || (kind === 'cycle' && row.op !== 0)) void flush()
    },
    flush,
    async rows(kind) {
      await flush()
      const all = JSON.parse((await files.read(FILE)) || '[]')
      return kind ? all.filter((r) => r.k === kind) : all
    },
    async clear() {
      buf = []
      await files.remove(FILE)
    },
  }
}

/** What the harness knew when it asked for a decision, and what came back: numbers only. */
export function cycleRow(run, step, first, d) {
  const h = run.history
  let repeats = 1
  for (let i = h.length - 2; i >= Math.max(0, h.length - 4) && h[i].gist === h.at(-1).gist; i--) repeats++
  return {
    ...runKey(run),
    step,
    done: h.length - run.before,
    lastOk: run.last ? (run.last.ok ? 1 : 0) : -1,
    lastLen: run.last ? run.last.text.length : 0,
    outside: run.last?.outside ? 1 : 0,
    repeats: h.length ? repeats : 0,
    auto: String(run.mode).startsWith('auto') ? 1 : 0,
    recalled: run.recalled ? 1 : 0,
    depth: run.depth,
    firstOp: OPS[first.op] ?? -1,
    op: OPS[d.op] ?? -1,
    ms: d.ms || 0,
  }
}
