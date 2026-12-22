// A routine that a chat runs (zod.routines.call) runs like a sub-agent: a chat of its own under the chat that called it, with its own spinner
// while it works, each call it makes as a tool row in it, and its answer as its reply. A routine the clock starts already has a chat of its own.
import { setRoutineRuns } from '../capability/call-trace.js'
import { updateRun } from '../chat/chat-files.js'
import { wrapEmitWithPersistence } from '../chat/chat-persist.js'
import { getHub } from '../hub/host.js'
import { pushChats } from './chat-push.js'
import { chatOf } from './conversation-map.js'
import { createPainter } from './paint.js'

let counter = 0
const shown = (v) => {
  const t = typeof v === 'string' ? v : JSON.stringify(v, null, 2)
  return String(t ?? '').slice(0, 3000)
}

setRoutineRuns(({ api, id }) => {
  const hub = getHub()
  if (!hub?.broadcastChat) return null
  const runId = `rt-${Date.now().toString(36)}-${++counter}`
  const parent = chatOf(api?.conversationId) || ''
  updateRun(
    runId,
    (r) => {
      r.subagentOf = parent || undefined
      r.title = id
      r.type = 'routine'
    },
    { create: true, title: id },
  )
  const send = (event) => hub.broadcastChat({ type: 'chat', runId, event })
  const paint = createPainter({ runId, emit: wrapEmitWithPersistence(runId, send), model: 'routine' })
  send({ kind: 'run_state', runId, active: true })
  paint.open()
  pushChats(hub)
  return {
    paint,
    finish(sub) {
      paint.token(
        sub?.ok ? shown(sub.value ?? 'Done.') : `Failed: ${shown(sub?.error || 'the routine did not finish')}`,
      )
      paint.close()
      send({ kind: 'done', runId })
      send({ kind: 'run_state', runId, active: false })
      pushChats(hub)
    },
  }
})
