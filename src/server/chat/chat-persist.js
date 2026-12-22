// Zod Agent — server-side chat persistence.
//
// run-engine.js's runChat/runLoop only STREAM events (emit()). wrapEmitWithPersistence(runId, emit) returns a drop-in replacement for
// `emit` that writes the message-shaping events (msg_start/token/tool_start/tool_end/msg_end/error, user_msg, self_msg) into the chat's
// own file, <pi folder>/chats/<id>.md (chat-files.js), then forwards the event to the real emit() unchanged. A run is durable whether or
// not any window is watching (a schedule, an API caller, a script).
//
// WRITES ARE BATCHED, AND NEVER SIT BETWEEN AN EVENT AND ITS EMIT. Mutations are queued and applied in ONE read-change-write of the file
// per flush: a 250ms timer for background events, and once at the terminal edges (error/done), AFTER emit() in the same synchronous
// block, so the UI sees msg_end/done at once while the file is already written before persistingEmit returns. A mid-switch (first token
// of a new message) only re-queues the old text. Persistence failures are swallowed: they must never take down a live run.

import { isDefaultTitle, titleFromPrompt } from '../../shared/text/chat-title.js'
import { updateRun } from './chat-files.js'

// token events fire 20-30x/sec during a stream: buffer text in memory and flush at most once per this interval
const TOKEN_FLUSH_MS = 400
// the other events coalesce into one write per this interval; terminal events flush at once (see persistingEmit)
const BATCH_FLUSH_MS = 250

// a run the server started by itself (a schedule, a queued run) is a "cron" chat; everything else is a direct one
const kindOf = (runId) => (/^(cronrun|qrun)-/.test(String(runId)) ? 'cron' : 'direct')

export function wrapEmitWithPersistence(runId, emit) {
  let pendingText = null // mid -> accumulated text not yet flushed
  let pendingMid = null
  const thoughts = new Map() // mid -> what the model has thought so far
  const whole = new Map() // mid -> ALL the text streamed into it so far (a flush writes the whole text, not just what came since the last flush)
  let flushTimer = null
  let pendingBatch = [] // queued mutation fns, applied together on flush
  let batchTimer = null

  // Errors always land inside an assistant bubble: the one this run was streaming into, else the last assistant message, else a fresh one.
  function attachErrorToAssistant(s, message, hint) {
    let m = null
    for (let i = s.messages.length - 1; i >= 0; i--) {
      if (s.messages[i] && s.messages[i].role === 'assistant' && s.messages[i].streaming) {
        m = s.messages[i]
        break
      }
    }
    if (!m) {
      const last = s.messages[s.messages.length - 1]
      if (last && last.role === 'assistant') m = last
    }
    if (!m) {
      m = {
        mid: `err${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        text: '',
        time: new Date().toISOString(),
        senderId: 'assistant',
        senderName: 'Zod',
      }
      s.messages.push(m)
    }
    m.error = { type: 'api', message, hint }
    m.streaming = false
  }

  // Apply the queued mutations to the chat's file in one read-change-write.
  function mutate(fns) {
    try {
      updateRun(
        runId,
        (run) => {
          if (!run.type || run.type === 'direct') run.type = kindOf(runId)
          for (const fn of fns) fn(run)
          run.updatedAt = Date.now()
        },
        { create: true },
      )
    } catch (_e) {
      /* never take down a live run */
    }
  }

  // The title a chat starts with: what the person asked, until the model names it (agent/title.js).
  const nameFromFirst = (run, text) => {
    if (!run.messages.some((x) => x.role === 'user') && isDefaultTitle(run.title)) run.title = titleFromPrompt(text)
  }

  function queueMutate(fn) {
    pendingBatch.push(fn)
    if (!batchTimer) batchTimer = setTimeout(flushBatch, BATCH_FLUSH_MS)
  }

  function flushBatch() {
    if (batchTimer) {
      clearTimeout(batchTimer)
      batchTimer = null
    }
    if (!pendingBatch.length) return
    const fns = pendingBatch
    pendingBatch = []
    mutate(fns)
  }

  function flushPendingText() {
    if (pendingMid === null || pendingText === null) return
    const mid = pendingMid
    const text = pendingText
    pendingMid = null
    pendingText = null
    queueMutate((run) => {
      const m = run.messages.find((x) => x && x.mid === mid)
      if (m) m.text = text
    })
  }

  function scheduleFlush() {
    if (flushTimer) return
    flushTimer = setTimeout(() => {
      flushTimer = null
      flushPendingText()
      flushBatch()
    }, TOKEN_FLUSH_MS)
  }

  return function persistingEmit(event) {
    let flushAfterEmit = false
    try {
      switch (event.kind) {
        case 'msg_start':
          queueMutate((run) => {
            const found = run.messages.find((x) => x && x.mid === event.msg.mid)
            // the bubble a restart cut off, written into again by the run picked up after it: its partial words and its "Interrupted"
            // mark go with it, so the chat shows one reply going on rather than a broken one beside a new one
            if (found) Object.assign(found, event.msg, { error: undefined })
            else run.messages.push({ ...event.msg })
          })
          break
        case 'user_msg': {
          // a run started over the API (not from the app's own composer): the question shows, once
          const um = event.msg
          queueMutate((run) => {
            nameFromFirst(run, um.text)
            // already there when the last thing said is this very question; asked again after an answer, it is new
            const last = [...run.messages].reverse().find((x) => x && x.role !== 'system' && x.role !== 'user-llm')
            if (!(last && last.role === 'user' && last.text === um.text)) run.messages.push({ ...um })
          })
          break
        }
        // A line the agent left for itself in this chat (chat_send). By its id, once: the same message can reach here from two writers
        // (this run's stream and the self-message module, whichever found the chat free).
        case 'self_msg': {
          const sm = event.msg
          queueMutate((run) => {
            nameFromFirst(run, sm.text)
            if (!run.messages.some((x) => x && x.mid === sm.mid)) run.messages.push({ ...sm })
          })
          break
        }
        case 'token': {
          if (pendingMid !== event.mid) flushPendingText() // switched messages: re-queue the old one's text first (queue only)
          whole.set(event.mid, (whole.get(event.mid) || '') + (event.text || ''))
          pendingMid = event.mid
          pendingText = whole.get(event.mid)
          scheduleFlush()
          break
        }
        case 'thinking': {
          // the model's own thinking, kept with its reply (capped) so it can be read again after a restart
          const mid = event.mid
          thoughts.set(mid, `${thoughts.get(mid) ? `${thoughts.get(mid)} ` : ''}${event.text || ''}`.slice(-4000))
          queueMutate((run) => {
            const m = run.messages.find((x) => x && x.mid === mid)
            if (m) m.thought = thoughts.get(mid)
          })
          break
        }
        case 'decision':
        case 'tool_start':
          queueMutate((run) => {
            const m = run.messages.find((x) => x && x.mid === event.mid)
            if (m) (m.toolRuns ||= []).push({ ...event.run })
          })
          break
        case 'tool_end':
          queueMutate((run) => {
            for (const m of run.messages) {
              const r = (m.toolRuns || []).find((x) => x && String(x.id) === String(event.rid))
              if (r) {
                Object.assign(r, event.patch)
                break
              }
            }
          })
          break
        case 'msg_end':
          if (pendingMid === event.mid) flushPendingText()
          queueMutate((run) => {
            const m = run.messages.find((x) => x && x.mid === event.mid)
            if (m) m.streaming = false
          })
          break
        case 'error':
          queueMutate((run) => attachErrorToAssistant(run, event.text, event.hint))
          flushAfterEmit = true
          break
        case 'done':
          flushAfterEmit = true
          break
      }
    } finally {
      // even if the broadcast itself throws, the terminal flush still runs
      try {
        emit(event)
      } finally {
        if (flushAfterEmit) {
          try {
            flushPendingText()
          } catch (_e) {
            /* mutate swallows */
          }
          flushBatch()
        }
      }
    }
  }
}
