// ── Routines: the window's way to change them, and the clock ────────────────────────────────────────────────────────────────────────────
// POST /api/schedules/op ({ op: run | toggle | remove | save }), backed by the files in workspace/routines, and every run is a chat session of its own
// (routines.js). The clock is `routinesTick`, every 15 s: it runs every routine that is due.
import { patch, thread } from '../hub/host.js'
import { mcpHttp } from '../hub/mcp-server.js'
import * as routines from './routines.js'

// every change is pushed to the open windows (they list the routines again)
const changed = () => {
  try {
    patch({ crons: routines.list() })
  } catch {
    /* no window open */
  }
}
const idOf = (a) => a.id || a.ref
const operations = new Map([
  // the window's save is the person writing the file: that exact text is approved
  [
    'save',
    (a) => {
      const source = a.source ?? a.code
      return routines.save({ id: idOf(a), source, on: a.on, approved: source !== undefined })
    },
  ],
  ['toggle', (a) => routines.toggle(a.ref)],
  // a click on Run is the person looking at this file: it is approved as it is, and runs with only what needs no one
  [
    'run',
    (a) => {
      const r = routines.get(a.ref)
      if (!r) return { error: `no routine "${a.ref}"` }
      if (r.error) return { error: r.error }
      if (routines.isRunning(r.id)) return { error: 'it is already running' }
      routines.approve(r.id, r.source)
      routines
        .run(r.id, { input: a.input })
        .catch(() => {})
        .finally(changed)
      return { started: r.id }
    },
  ],
  ['remove', (a) => routines.remove(a.ref)],
])

/** /api/schedules/*: only POST /op. A caller not at this computer changes routines only when this deployment authenticated it. */
export async function routinesApi(seg, method, b, { remote } = {}) {
  const out = (json, status = 200) => ({ json, status })
  if (remote && !process.env.ZOD_ACCESS_PASSWORD && method !== 'GET')
    return out(
      {
        ok: false,
        error:
          'routines can only be changed on the computer Zod runs on (set ZOD_ACCESS_PASSWORD to allow an authenticated remote)',
      },
      403,
    )
  if (method === 'POST' && seg[0] === 'op') {
    const { op, ...a } = b || {}
    const run = operations.get(op)
    const r = run ? run(a) : { error: 'op is save, toggle, run or remove' }
    if (r?.error) return out({ ok: false, error: r.error }, 400)
    changed()
    return out({ ok: true, ...r })
  }
  return out({ ok: false, error: 'no such schedules route' }, 404)
}

/** The MCP endpoint (/mcp and POST /). */
export const routinesHttp = mcpHttp()

/** The clock: every routine that is due starts (and writes its run when it ends). */
export async function routinesTick() {
  if (thread !== 'main') return
  if (routines.tick().length) changed()
}
