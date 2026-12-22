// ── Tasks: long work that outlives one call (a command, a terminal, a provider request) ───────────────────────────────
// Runs task definitions of the shape Zod already has (`{ definition: { name, initial, phases, abort } }`), without Pi: a task is a record
// { id, kind, input, state: { status, checkpoint, outcome } } kept as a small file (state/journal/tasks/<id>.json), driven phase by phase:
// the phase named by checkpoint.phase runs, its commits change the state, the next phase runs, until the state is terminal. A task that was
// running when the app stopped and was started with abandonOnRestart is aborted at the next start (its abort handler kills what it left).
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { readJson, writeJson } from '../server/core/files.js'

export function createTasks({ dir, definitions = [] }) {
  mkdirSync(dir, { recursive: true })
  const defs = new Map(definitions.map((d) => [d.definition.name, d.definition]))
  const tasks = new Map() // id -> { rec, ctl, waiters, done, driving }
  let counter = 0
  for (const f of existsSync(dir) ? readdirSync(dir) : []) {
    const rec = readJson(join(dir, f), null)
    if (!rec?.id) continue
    counter = Math.max(counter, rec.id)
    tasks.set(rec.id, { rec, ctl: new AbortController(), waiters: [], driving: false })
  }
  const save = (rec) => writeJson(join(dir, `${rec.id}.json`), rec)
  const isTerminal = (rec) => rec.state.status === 'terminal'
  const view = (rec) => ({
    ...rec,
    id: rec.id,
    kind: rec.kind,
    input: rec.input,
    state: rec.state,
    abortReason: rec.abortReason,
  })

  const settle = (t) => {
    if (!isTerminal(t.rec)) return
    for (const w of t.waiters.splice(0)) w(view(t.rec))
  }

  const runtimeFor = (t) => ({
    taskId: t.rec.id,
    signal: t.ctl.signal,
    async commit(fn) {
      const patch = fn(view(t.rec)) || {}
      t.rec.state = {
        ...t.rec.state,
        ...(patch.status ? { status: patch.status } : {}),
        ...(patch.checkpoint ? { checkpoint: patch.checkpoint } : {}),
        ...(patch.outcome ? { outcome: patch.outcome } : {}),
      }
      save(t.rec)
      settle(t)
    },
    async memo(key, a, b) {
      t.rec.memo ||= {}
      if (b === undefined && !(typeof a === 'boolean')) return t.rec.memo[key]
      t.rec.memo[key] = a
      save(t.rec)
      return a
    },
  })

  async function drive(t) {
    if (t.driving) return
    t.driving = true
    const def = defs.get(t.rec.kind)
    try {
      while (def && !isTerminal(t.rec) && !t.ctl.signal.aborted) {
        const phase = t.rec.state.checkpoint?.phase
        const fn = def.phases?.[phase]
        if (!fn) break
        const before = JSON.stringify([phase, t.rec.state.status])
        await fn(view(t.rec), runtimeFor(t), undefined)
        if (!isTerminal(t.rec) && JSON.stringify([t.rec.state.checkpoint?.phase, t.rec.state.status]) === before) break
      }
    } catch (e) {
      if (!isTerminal(t.rec))
        await runtimeFor(t).commit(() => ({
          status: 'terminal',
          outcome: { status: 'failed', error: { message: String(e?.message || e) } },
        }))
    } finally {
      t.driving = false
    }
  }

  async function abortTask(id, reason = 'cancelled') {
    const t = tasks.get(id)
    if (!t || isTerminal(t.rec)) return
    t.rec.abortReason = reason
    t.ctl.abort()
    const def = defs.get(t.rec.kind)
    if (def?.abort) await def.abort(view(t.rec), runtimeFor(t), undefined)
    if (!isTerminal(t.rec))
      await runtimeFor(t).commit(() => ({ status: 'terminal', outcome: { status: 'aborted', reason } }))
  }

  const harness = {
    /** The same shape Pi's commit gives a caller: a transaction that can list and create tasks. */
    async commit(fn) {
      const tx = {
        scanTasks: async ({ kind, status, order } = {}, limit = 100) => {
          const items = [...tasks.values()]
            .map((t) => view(t.rec))
            .filter((r) => (!kind || r.kind === kind) && (!status || r.state.status === status))
          items.sort((a, b) => (order === 'descending' ? b.id - a.id : a.id - b.id))
          return { items: items.slice(0, limit) }
        },
        createTask: (def, input, options = {}) => {
          const d = def.definition
          defs.set(d.name, d)
          const rec = {
            id: ++counter,
            kind: d.name,
            input,
            options: { abandonOnRestart: !!options.abandonOnRestart },
            startedAt: Date.now(),
            state: { status: 'pending', checkpoint: d.initial ? d.initial(input) : { phase: 'start' } },
          }
          const t = { rec, ctl: new AbortController(), waiters: [], driving: false }
          tasks.set(rec.id, t)
          save(rec)
          queueMicrotask(() => drive(t))
          return rec.id
        },
      }
      return fn(tx)
    },
    getTask: async (id) => (tasks.has(id) ? view(tasks.get(id).rec) : null),
    waitForTask: (id) => {
      const t = tasks.get(id)
      if (!t) return Promise.reject(new Error(`no task ${id}`))
      if (isTerminal(t.rec)) return Promise.resolve(view(t.rec))
      return new Promise((resolve) => t.waiters.push(resolve))
    },
    abortTask: (id) => abortTask(id),
    /** At start: a task cut off by a stop that asked to be abandoned is aborted now ("restart"), and what it left is killed. */
    async settleAfterRestart() {
      let n = 0
      for (const t of tasks.values()) {
        if (isTerminal(t.rec) || !t.rec.options?.abandonOnRestart) continue
        await abortTask(t.rec.id, 'restart')
        n++
      }
      return n
    },
  }
  return harness
}
