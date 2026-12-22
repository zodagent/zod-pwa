// ── The 15-second clock ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Links the hub to the agent and the shared host, marks a message left streaming by a crashed process as expired, and every 15 s gives
// Routines (which runs what is due) and Connectors (which keeps its servers up) their tick, once.
import { recoverStuckStreaming } from '../chat/chat-files.js'
import { createLogger } from '../core/logger.js'

const log = createLogger('Scheduler')

let timer = null

export function startScheduler({ hubServer } = {}) {
  import('../agent/engine-host.js')
    .then(async (m) => {
      m.setAgentHub(hubServer)
      // the agent opens at start, before anyone writes: work cut off by the last stop resumes by itself (engine-host getAgent)
      try {
        await m.getAgent()
      } catch (e) {
        log.warn('agent open at start failed', { error: String(e?.message || e).slice(0, 300) })
      }
    })
    .catch((e) => log.warn('agent hub link failed', { error: String(e) }))
  import('../hub/host.js').then((m) => m.setHub(hubServer)).catch(() => {})
  if (timer) return
  log.info('startScheduler')
  const recovered = recoverStuckStreaming()
  import('../core/notifications.js').then((m) => m.expireApprovals()).catch(() => {})
  if (recovered) log.warn('recovered stuck streaming message(s) from a prior run', { count: recovered })
  timer = setInterval(() => {
    Promise.all([import('../schedules/server.js'), import('../connectors/server.js')])
      .then(async ([sch, con]) => {
        for (const [id, tick] of [
          ['routines', sch.routinesTick],
          ['connectors', con.connectorHooks.tick],
        ]) {
          try {
            await tick()
          } catch (e) {
            log.warn('timer work failed', { id, error: String(e?.message || e) })
          }
        }
      })
      .catch(() => {})
  }, 15000)
}
