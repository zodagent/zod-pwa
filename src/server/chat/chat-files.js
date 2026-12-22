// ── Chats as plain files, kept in Pi's folder ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// A chat is <pi folder>/chats/<id>.md (core/chat-store.js): a small header, then the turns in order, readable and editable in any editor:
//
//   # Late orders
//
//   - id: 7f3c…
//   - created: 2026-12-09T10:00:00.000Z
//   - kind: direct            (direct | group | cron …)
//   - parent: 12ab…           (only a sub-chat has one)
//
//   ## user
//   <!-- {"mid":"u1","time":"10:00 AM"} -->
//
//   Which orders are late?
//
//   ## assistant
//   <!-- {"mid":"a1","time":"10:00 AM","senderName":"Zod"} -->
//
//   Three are.
//
//       - tool orders_list ok #t1 · {"status":"late"} → 3 rows
//
// The file is the truth: there is no index and no other copy. The canvas reads these files itself through /api/files (client/three/zodFiles.js); the
// agent's own durable conversation (agent/storage.js) is separate and is not touched here. A tool call keeps its name, status, id and a
// short summary of its arguments and result (not the full payloads); an answer's thinking and flow log are not kept.

import { fromMarkdown, searchIn, toMarkdown } from '../../shared/chat-markdown.js'
import { chatIds, readChat, removeChat, writeChat } from '../core/chat-store.js'
import { withLock } from '../core/files.js'
import { appSettings } from '../core/settings.js'

// ── the folder ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const lock = (id, fn) => withLock(`chat-${id}`, fn, 'a chat is being saved')

/** One chat by id, or null. */
export function getRun(id) {
  const text = readChat(id)
  return text === null ? null : fromMarkdown(text)
}

/** Save a whole chat (replacing the file). */
export function saveRun(run) {
  if (!run?.id) throw new Error('a chat needs an id')
  writeChat(run.id, toMarkdown(run))
}

/**
 * Change one chat under its lock: `fn(run)` mutates it (or returns a replacement). With `create`, a chat that is not there yet starts
 * as `{ id, title, type: 'direct', createdAt, messages: [] }`. Returns the saved chat, or null when there is none and `create` is off.
 */
export function updateRun(id, fn, { create = false, title } = {}) {
  return lock(id, () => {
    let run = getRun(id)
    if (!run) {
      if (!create) return null
      run = { id, title: title || 'New chat', type: 'direct', createdAt: Date.now(), messages: [] }
      // the work folder this chat started in names its project in the sidebar
      const folder = String(appSettings().workFolder || '').replace(/[\\/]+$/, '')
      if (folder) {
        run.project = folder.split(/[\\/]/).pop()
        run.folder = folder
      }
    }
    const next = fn(run) || run
    writeChat(id, toMarkdown(next))
    return next
  })
}

/** Every chat, as run objects, oldest first. */
export function listRuns() {
  const runs = []
  for (const id of chatIds()) {
    try {
      const run = fromMarkdown(readChat(id) || '')
      if (run) runs.push(run)
    } catch {
      /* a file somebody is writing to: the next read has it */
    }
  }
  return runs.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
}

/** The saved document with `runs`: the document plus `runs`, the chats read from the files (null when there is neither). */
export function stateWithChats(data) {
  const runs = listRuns()
  if (!data && !runs.length) return null
  return { ...(data || {}), runs }
}

/** Delete a chat and the sub-chats it started. Returns whether the chat was there. */
export function removeRun(id) {
  const all = listRuns()
  const there = all.some((r) => r.id === id)
  for (const r of all) if (r.id === id || r.subagentOf === id) removeChat(r.id)
  return there
}

export const removeAllRuns = () => {
  for (const r of listRuns()) removeChat(r.id)
}

/** A restart leaves an answer that was still streaming marked as streaming: say it was interrupted. Returns how many. */
export function recoverStuckStreaming() {
  let n = 0
  for (const run of listRuns()) {
    if (
      !run.messages.some(
        (m) => m.streaming || m.approval?.state === 'pending' || m.toolRuns?.some((t) => t.status === 'running'),
      )
    )
      continue
    updateRun(run.id, (r) => {
      for (const m of r.messages) {
        if (m.streaming) {
          m.streaming = false
          m.error = { type: 'api', message: 'Interrupted', hint: 'The server restarted before this reply finished.' }
          n++
        }
        // a call that was still running when the server stopped did not finish: it must not stay "loading"
        for (const t of m.toolRuns || [])
          if (t.status === 'running') Object.assign(t, { status: 'error', result: 'Interrupted: the server restarted' })
        if (m.approval?.state === 'pending') m.approval.state = 'expired'
      }
    })
  }
  return n
}

/** The chats whose words contain every word of `query`, best first (shared/chat-markdown.js does the matching). */
export const searchRuns = (query, limit = 30) => searchIn(listRuns(), query, limit)
