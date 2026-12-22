// A routine's calls, drawn in the chat as they happen: each call the script makes is a tool row of its own (running, then its answer and
// any picture), next to the Plan row that holds the script. Only the real run is drawn; the planning pass would show every read twice.

// the chat painter of each conversation, set by the painter itself when a run starts
const painters = new Map()
export const traceTo = (convId, painter) => convId && painters.set(convId, painter)

// how a routine that a script calls gets a chat of its own (agent/routine-chats.js sets it): ({ api, id }) -> { paint, finish(result) } | null
let routineChatsFactory = () => null
export const setRoutineRuns = (fn) => {
  routineChatsFactory = fn
}

const NAME = (id) => id.replace(/\./g, '_')

/** `reg` with its calls reported to the run's chat, or `reg` itself when there is no chat to show them in. */
export function tracedFor(reg, api) {
  const parent = painters.get(api?.conversationId)
  if (!parent) return reg
  let n = 0
  const routines = new Map() // routine id -> its own chat, while it runs
  return {
    ...reg,
    onRoutine({ id }) {
      const run = routineChatsFactory({ api, id })
      if (!run) return undefined
      routines.set(id, run)
      return (result) => {
        routines.delete(id)
        run.finish(result)
      }
    },
    async call(id, args, ctx = {}) {
      if (!String(ctx.reason || '').startsWith('script:real')) return reg.call(id, args, ctx)
      const paint = routines.get(String(ctx.reason).slice('script:real '.length))?.paint || parent
      const rid = `${api.callId}.${++n}`
      const t0 = Date.now()
      paint.toolStart(rid, id, { tool: NAME(id), ...args })
      const r = await reg.call(id, args, ctx)
      const out = r.value?.output
      const text = Array.isArray(out)
        ? out.map((o) => o?.text ?? '').join('\n')
        : JSON.stringify(r.value ?? r.error ?? '')
      const ok = r.ok || /"exitCode"/.test(text)
      paint.toolEnd(
        rid,
        ok,
        ok ? text.slice(0, 160) : `Failed: ${String(r.error || text).slice(0, 200)}`,
        Date.now() - t0,
        text.slice(0, 6000),
        out,
      )
      return r
    },
  }
}
