// ── Telling the person what Zod is doing and what it did ─────────────────────────────────────────────────────────────────────────────
// One call from any thread: say('Looking at your screen', 'progress'). Every open window shows it as a toast (the window turns a new
// notification into one: client/three/canvas/feedback.js). What the person needs to read again stays in the bell; what only says "now doing
// this" or "done" goes by itself a minute later, so a busy agent does not fill the bell.
//   progress  something is happening now          (a toast, not kept)
//   success   something was done                  (a toast, not kept; `keep: true` puts it in the bell)
//   info      something worth knowing              (a toast and the bell)
//   warning / error   a problem                    (a toast and the bell)
import { addNotification } from './notifications.js'

const TONE = { progress: 'info', success: 'success', info: 'info', warning: 'warning', error: 'error' }

/**
 * @param {string} text what to say, in a short plain sentence
 * @param {'progress'|'success'|'info'|'warning'|'error'} [kind]
 * @param {{ detail?: string, keep?: boolean, link?: string }} [o]
 */
export function say(text, kind = 'info', { detail = '', keep = false, link = '' } = {}) {
  const title = String(text || '').trim()
  if (!title) return null
  const tone = TONE[kind] || 'info'
  const ephemeral = !keep && (kind === 'progress' || kind === 'success')
  try {
    return addNotification({ title, body: detail, tone, link, ephemeral })
  } catch {
    return null // saying something must never stop the work it is about
  }
}
