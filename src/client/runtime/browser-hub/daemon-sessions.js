// What the MCP clients did through the daemon (Claude Code, Cursor, any client), as chats the window lists and opens next to the person's own. The daemon keeps the record
// (GET /api/daemon/sessions, GET /api/daemon/sessions/<id>; zod-daemon/sessions.go); this only turns it into the chat file format, read-only, so the sidebar, the search and the chat
// view need no new code. Nothing is stored here: a session is read from the daemon each time it changed, and deleting one asks the daemon to forget it.
// Hub file touched for this: it goes with the hub when the hub moves into the daemon (then the daemon writes these chats itself).
import { toMarkdown } from '../../../shared/chat-markdown.js'

const SHOWN = 30 // sessions listed: the newest
const BURST_MS = 60000 // calls less than this apart are one message
const CALLS_MAX = 400 // calls drawn per session (the daemon keeps up to 1000)

export const sessionIdOf = (rel) => /^chats\/(mcp-[\w.-]{1,70})\.md$/.exec(rel)?.[1] || ''

const kb = (n) => (n < 1024 ? `${Math.round(n)} B` : `${(n / 1024).toFixed(1)} KB`)
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** The first message of a session: who, how much, and what the cost saving spared. */
function summary(head) {
  const spared =
    head.savedBytes > 0
      ? ` Zod's cost saving spared it ${kb(head.savedBytes)} of answers${head.rawBytes ? ` (${Math.round((head.savedBytes / head.rawBytes) * 100)}% of what the tools said)` : ''}.`
      : ''
  return `${head.title} used Zod through MCP: ${plural(head.calls, 'call')}${head.failed ? `, ${head.failed} failed` : ''}.${spared}`
}

const toolRun = (c) => ({
  id: c.seq,
  name: c.tool,
  status: c.ok ? 'ok' : 'err',
  args: c.args && typeof c.args === 'object' ? c.args : c.args ? { value: c.args } : undefined,
  result: c.ok ? c.result : c.error || c.result,
})

/** A session and its calls as the run object a chat file is written from: one message per burst of calls. */
export function sessionRun(head, calls) {
  const messages = [{ role: 'user', text: summary(head) }]
  let burst = null
  let at = 0
  for (const c of calls.slice(-CALLS_MAX)) {
    if (!burst || c.t - at > BURST_MS) {
      burst = { role: 'assistant', text: clock(c.t), toolRuns: [] }
      messages.push(burst)
    }
    at = c.t
    burst.toolRuns.push(toolRun(c))
  }
  for (const m of messages) if (m.toolRuns) m.text = `${m.text} · ${plural(m.toolRuns.length, 'call')}`
  return {
    id: head.id,
    title: `${head.title} · MCP`,
    type: 'direct',
    createdAt: head.since,
    updatedAt: head.last,
    messages,
  }
}

/**
 * The sessions of the paired daemon as read-only chats. `link` is the hub's daemon link (api(method, path, body, withStatus)); every failure is an empty list, never an error:
 * a daemon without sessions (an older one), or none paired, simply shows none.
 */
export function createSessionChats({ link }) {
  let heads = { at: 0, list: [] }
  const text = new Map() // id -> { sig, md }
  async function load(force = false) {
    if (!link.paired()) return []
    if (!force && Date.now() - heads.at < 1500) return heads.list
    try {
      const r = await link.api('GET', `/api/daemon/sessions?limit=${SHOWN}`, undefined, true)
      heads = { at: Date.now(), list: r.status === 200 && Array.isArray(r.json?.sessions) ? r.json.sessions : [] }
    } catch {
      heads = { at: Date.now(), list: [] }
    }
    return heads.list
  }
  return {
    /** Entries in the shape of the files API listing, for the folder chats/. */
    async entries() {
      return (await load()).map((h) => ({ name: `${h.id}.md`, dir: false, size: 200 + h.calls * 120, mtime: h.last }))
    },
    /** The chat file of a session, or null. Read again from the daemon only when the session has changed. */
    async read(id) {
      const h = (await load()).find((x) => x.id === id)
      if (!h) return null
      const sig = `${h.last}|${h.calls}|${h.savedBytes}`
      const kept = text.get(id)
      if (kept?.sig === sig) return kept.md
      try {
        const r = await link.api('GET', `/api/daemon/sessions/${encodeURIComponent(id)}?limit=1000`, undefined, true)
        if (r.status !== 200 || !r.json?.session) return null
        const md = toMarkdown(sessionRun(r.json.session, r.json.calls || []))
        text.set(id, { sig, md })
        return md
      } catch {
        return null
      }
    },
    /** Asks the daemon to forget a session (it is not recorded again). */
    async remove(id) {
      try {
        await link.api('POST', '/api/daemon/sessions/remove', { id })
      } catch {}
      text.delete(id)
      heads.at = 0
      return { ok: true }
    },
  }
}
