// ZOD Agent — interactive chat worker (runs in a Bun worker thread).
// Runs runChat (the agent-graph streaming loop) OFF the main thread so the
// desktop UI — the loopback provider proxy, the /zod-chat WebSocket, tool RPCs,
// and file storage — never blocks on a long agent run. Events are posted back
// to the main thread, which broadcasts them to the webview.
//
// hostCall: some tools (confirm, timer) need state that must outlive this
// worker (a timer set mid-run has to keep ticking after the run — and this
// worker — finishes) or need to reach the user (confirm). Those calls are
// relayed to the long-lived main thread (local-hub.js owns the actual timer
// registry / pending-confirm map) via postMessage request/response, keyed by
// callId.

import { parentPort } from 'node:worker_threads'
import { setRemoteSink } from '../core/logger.js'
import { startParts } from '../hub/host.js'
import { runChat } from '../runs/run-engine.js'

// this thread has its own module registry: its own copy of every plugin (their router tools)
const pluginsReady = startParts().catch(() => [])

// This worker has its own module registry, so its own logger.js instance and
// ring buffer — every "run start"/"tool_start"/"run done" line runChat logs
// here would otherwise be invisible to the main thread's get_logs (MCP) tool
// and to the health-check log. Forward every line back so the main thread's
// ring buffer sees the full run, same as if it had run inline.
setRemoteSink((level, context, args) => {
  try {
    parentPort.postMessage({
      type: 'log',
      level,
      context,
      args: args.map((a) => (a instanceof Error ? String(a.stack || a.message) : a)),
    })
  } catch {}
})

// Per-run controls, not one module-level ctrl: local-hub.js parks this
// worker in an idle pool after a run finishes and reuses it for the next
// chatStart (spawning a fresh Worker costs ~500-900ms of module import before
// the first event, which was a third of a static flow's wall time), so the
// ctrl a "stop" targets has to be the one belonging to the runId the stop
// names — a module-level ctrl from a previous run would be a no-op, and
// stopping a foreign run would be worse. A "stop" without a runId (defensive
// — local-hub always sends one now) stops every active run in this worker.
const ctrls = new Map()
let hostCallSeq = 0
const pendingHostCalls = new Map()

function hostCall(call, payload) {
  return new Promise((resolve) => {
    const callId = ++hostCallSeq
    pendingHostCalls.set(callId, resolve)
    try {
      parentPort.postMessage({ type: 'hostCall', callId, call, payload })
    } catch {
      resolve(undefined)
    }
  })
}

parentPort.on('message', (msg) => {
  if (!msg) return
  if (msg.type === 'run') {
    const { req, runId } = msg
    const ctrl = { stopped: false }
    ctrls.set(runId, ctrl)
    pluginsReady
      .then(() =>
        runChat(
          req,
          (event) => {
            try {
              parentPort.postMessage({ type: 'event', runId, event })
            } catch {}
          },
          ctrl,
          hostCall,
        ),
      )
      .then(() => {
        ctrls.delete(runId)
        parentPort.postMessage({ type: 'done', runId })
      })
      .catch((e) => {
        ctrls.delete(runId)
        try {
          parentPort.postMessage({
            type: 'event',
            runId,
            event: { kind: 'error', runId: req.runId, text: String(e?.message || e) },
          })
        } catch {}
        parentPort.postMessage({ type: 'done', runId })
      })
  } else if (msg.type === 'warm') {
    // Boot-time cache warm: build the ACTIVE flow's routing jump (the same
    // call the first run will make) so this thread's first chat doesn't pay
    // the cold makeJump (reading the flow's words into its index) on the
    // request's critical path. Best-effort — if a connector isn't registered
    // yet, the first run just builds it itself, exactly as before.
  } else if (msg.type === 'stop') {
    const targets = msg.runId != null ? [ctrls.get(msg.runId)].filter(Boolean) : [...ctrls.values()]
    for (const ctrl of targets) {
      ctrl.stopped = true
      // runLoop (run-engine.js) wires ctrl.abort to the active provider's
      // abort() once it starts a request — call it so a stop click cancels an
      // in-flight generation immediately instead of waiting for ctrl.stopped
      // to be polled at the next round/tool-call boundary.
      ctrl.abort?.()
    }
  } else if (msg.type === 'hostCallResult') {
    const resolve = pendingHostCalls.get(msg.callId)
    if (resolve) {
      pendingHostCalls.delete(msg.callId)
      resolve(msg.value)
    }
  }
})
