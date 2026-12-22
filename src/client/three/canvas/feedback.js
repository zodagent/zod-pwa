// ── What Zod says it is doing and has done: toasts for the notifications that just arrived ──────────────────────────────────────────
// The server says things with core/feedback.js (a notification file: a result or a problem stays in the bell, a "now doing this" is marked
// ephemeral and goes by itself). Every window turns the ones that are new into a toast, whether the work was started here or by the agent.
// Pure: it takes the notes and says which toasts to show; chatActions.js shows them.
const FRESH_MS = 20_000
const KIND = { bad: 'danger', warn: 'warning', ok: 'success', info: 'info' }
const SHOWN_MS = { danger: 5200, warning: 4600, success: 2800, info: 2400 }

/** `seen` is a Set of note ids this window already looked at. The first call only learns what is there (nothing old is toasted). */
export function newFeedback(seen, notes, now = Date.now()) {
  const first = seen.size === 0 && !seen.primed
  seen.primed = true
  const out = []
  for (const n of notes) {
    if (seen.has(n.id)) continue
    seen.add(n.id)
    if (first || n.kind === 'run' || now - (n.t || 0) > FRESH_MS) continue
    const kind = KIND[n.level] || 'info'
    out.push({ msg: n.title, kind, dur: SHOWN_MS[kind] / 1000, id: n.id })
  }
  return out
}

/** The notes the bell shows: what was only "now doing this" is not in it. */
export const forBell = (notes) => notes.filter((n) => !n.ephemeral)

/** A line of markdown as plain words, for the one-line preview of a notification (the opened one is drawn as markdown). */
export function plainText(md) {
  return String(md || '')
    .replace(/```[a-z0-9_-]*\n?/gi, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(?:#{1,6}|[-*+]|\d+\.|>)\s+/gm, '')
    .replace(/(\*\*|__|~~|[*_`])/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}
