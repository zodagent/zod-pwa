// ── A run's painter: turns a run's events into the chat events the window draws (messages, tokens, tool rows, the log) ───────────────
// Used by the agent (harness.js) and by the offline engine (the Flows connector), so it belongs to neither.

import { randomUUID } from 'node:crypto'
import { traceTo } from '../capability/call-trace.js'
import { keepToolImage } from './tool-images.js'

export function createPainter({ runId, emit, model, convId, mid: seed = null }) {
  const time = () => new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })
  const toolNames = new Map() // a tool call's id -> what it is called (names the file of a picture it returns)
  const pendingThoughts = [] // a thought before any message exists (a retry note) waits for one: it must not make an empty bubble of its own
  let mid = null,
    label = 'Zod',
    toolCount = 0,
    chatText = '',
    logMid = null,
    msgText = '' // logMid: the first message of the run - the whole log lives on it
  const p = {
    get mid() {
      return mid
    },
    get toolCount() {
      return toolCount
    },
    get chatText() {
      return chatText
    },
    get msgText() {
      return msgText
    }, // the CURRENT message's text - whether this bubble already says something
    open(name) {
      if (mid && !name) return mid
      if (mid) p.close()
      // `seed`: the bubble a restart cut off, so the run that was picked up again goes on writing it in place of the "Interrupted" mark
      mid = seed || randomUUID()
      seed = null
      label = name || 'Zod'
      msgText = ''
      if (!logMid) logMid = mid
      emit({
        kind: 'msg_start',
        runId,
        msg: {
          mid,
          role: 'assistant',
          text: '',
          model,
          time: time(),
          streaming: true,
          startedAt: Date.now(),
          toolRuns: [],
          senderId: label === 'Zod' ? 'assistant' : label.slice(0, 30),
          senderName: label,
        },
      })
      for (const t of pendingThoughts.splice(0)) emit({ kind: 'thinking', runId, mid, text: t })
      return mid
    },
    close() {
      if (mid) {
        emit({ kind: 'msg_end', runId, mid })
        mid = null
      }
    },
    token(text) {
      if (!text) return
      p.open()
      chatText += text
      msgText += text
      emit({ kind: 'token', runId, mid, text })
    },
    // A node's Message field: streamed into the chat like the model's own reply - small
    // chunks, so it TYPES itself in instead of appearing whole (the model's tokens arrive
    // over the wire at their own pace; a node's message is one string, so the pacing happens
    // here). ~30 chunks at 10ms = a long message lands in ~0.3s - still visibly typed, no
    // longer a stall that made the whole run feel stuck (it used to be ~1.2s per message).
    async say(text) {
      text = String(text || '')
      if (!text) return
      p.open()
      const sep = chatText ? '\n\n' : ''
      const step = Math.max(2, Math.ceil(text.length / 30))
      for (let i = 0; i < text.length; i += step) {
        p.token((i === 0 ? sep : '') + text.slice(i, i + step))
        await new Promise((r) => setTimeout(r, 10))
      }
    },
    think(text) {
      if (!text) return
      if (!mid) {
        pendingThoughts.push(String(text))
        return
      }
      emit({ kind: 'thinking', runId, mid, text: String(text) })
    },
    signal(type, detail) {
      emit({ kind: 'signal', runId, signal: { type, detail } })
    },
    toolStart(id, name, args, doing) {
      p.open()
      toolCount++
      toolNames.set(id, name)
      emit({
        kind: 'tool_start',
        runId,
        mid,
        run: {
          id,
          name,
          status: 'running',
          args,
          startedAt: Date.now(),
          at: msgText.length,
          ...(doing ? { doing } : {}),
        },
      })
    },
    // a decision of the decision model: a finished row among the reply's steps (its own event kind, so nothing that counts tool runs counts it)
    decision(id, line, detail, ms) {
      p.open()
      emit({
        kind: 'decision',
        runId,
        mid,
        run: {
          id,
          name: 'decision',
          status: 'success',
          args: { tool: 'decision', decision: line },
          result: line,
          detail,
          durationMs: ms,
          startedAt: Date.now(),
          at: msgText.length,
        },
      })
    },
    // `content` is what the tool returned: a picture in it (a screenshot) is kept as a file and shown in the tool's row
    toolEnd(id, ok, result, ms, detail, content) {
      emit({
        kind: 'tool_end',
        runId,
        mid,
        rid: id,
        patch: { status: ok ? 'success' : 'error', result, durationMs: ms, ...(detail ? { detail } : {}) },
      })
      if (ok && content) void keepToolImage(content, toolNames.get(id)).then((image) => image && p.toolImage(id, image))
    },
    // a picture the tool returned (a screenshot): its address, so the tool's row can show it
    toolImage(id, image) {
      emit({ kind: 'tool_end', runId, mid, rid: id, patch: { image } })
    },
    // Every flow event, in full, for the Log section (chat bubble + Agent Brain panel). Stored on the message as m.flowLog.
    log(entry) {
      p.open()
      emit({ kind: 'flow_log', runId, mid: logMid, entry: { ...entry, ts: Date.now() } })
    },
    resetChat() {
      chatText = ''
    },
  }
  traceTo(convId, p)
  return p
}
