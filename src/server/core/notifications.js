// ── Notifications: the server is their one writer ─────────────────────────────────────────────────────────────────────────────
// One JSON file each, workspace/notifications/<id>.json: { id, kind, tone, title, body, at, read, sessionId, runId, link }. The
// bell reads them newest first; the backup takes them with the rest of the workspace.

import { notifyDesktop } from './desktop-notify.js'
import { fileName, withLock } from './files.js'
import { list as listDir, read as readFile, remove as removeNote, write as writeNote } from './workspace.js'

const DIR = 'notifications'
const NOTE_CAP = 500
const pathOf = (id) => `${DIR}/${fileName(id)}.json`

const fromFile = (name) => {
  try {
    const d = JSON.parse(readFile(`${DIR}/${name}`) || '')
    return d?.id ? { ...d, id: String(d.id), title: String(d.title ?? ''), body: String(d.body ?? '') } : null
  } catch {
    return null
  }
}
const toFile = (n) => `${JSON.stringify(n, null, 2)}\n`

/** Every notification, newest first. */
export const readNotifications = () =>
  listDir(DIR)
    .filter((n) => n.endsWith('.json'))
    .map(fromFile)
    .filter(Boolean)
    .sort((a, b) => (b.at || 0) - (a.at || 0))

// a notification the server makes (a routine's notification, at any hour): saved here and pushed to the open windows, so it is in the bell, in
// in:notifications and before any event schedule, whether or not a window is open
let pushPatch = () => {}
export function addNotification({
  title,
  body = '',
  tone = 'info',
  link = '',
  sessionId = '',
  ephemeral = false,
} = {}) {
  return notificationsOp({ op: 'add', item: { kind: 'toast', tone, title, body, link, sessionId, ephemeral } }).item
}
// The one writer of the notifications: the window's toasts, a flow's notify:, the verbs (read, dismiss). Every change is saved here and pushed to every
// window.
//   { op: 'add', item } | { op: 'read', id } | { op: 'readAll' } | { op: 'dismiss', id } | { op: 'clear' }
export function notificationsOp({ op, item, id } = {}) {
  let out = {}
  withLock(
    'notifications',
    () => {
      const items = readNotifications()
      if (op === 'add') {
        if (!item?.title) {
          out = { error: 'a notification needs a title' }
          return
        }
        const now = Date.now()
        const it = {
          id: item.id || `n-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
          kind: item.kind || 'toast',
          tone: item.tone || '',
          title: String(item.title).slice(0, 160),
          body: String(item.body || '').slice(0, 4000),
          at: Number(item.at) || now,
          read: false,
          sessionId: item.sessionId || '',
          runId: item.runId || '',
          link: item.link || '',
          ...(item.ephemeral ? { ephemeral: true } : {}),
          ...(item.approvalId ? { approvalId: String(item.approvalId) } : {}), // a question waiting for Allow / Deny
        }
        // a toast that only says what is happening is not kept: the bell holds results and problems, and these go a minute after they were said
        for (const old of items) if (old.ephemeral && it.at - (old.at || 0) > 60_000) removeNote(pathOf(old.id))
        const top = items[0] // the same line again within 2 s (a retried save, a burst of one error) is one notification
        if (top && top.kind === it.kind && top.title === it.title && it.at - top.at < 2000) {
          out = { item: top, same: true }
          return
        }
        if (!items.some((x) => x.id === it.id)) {
          writeNote(pathOf(it.id), toFile(it))
          for (const old of items.slice(NOTE_CAP - 1)) removeNote(pathOf(old.id))
        }
        out = { item: it }
        // everything the bell gets (but a toast that only says what is happening) is on the desktop too
        if (!it.ephemeral)
          notifyDesktop(
            it.kind === 'approval' ? 'Zod needs your OK' : 'Zod',
            `${it.title}${it.body && it.kind !== 'approval' ? ` — ${it.body}` : ''}`,
          )
      } else if (op === 'read') {
        const n = items.find((x) => x.id === id)
        if (n && !n.read) writeNote(pathOf(n.id), toFile({ ...n, read: true }))
      } else if (op === 'readAll') {
        for (const n of items) if (!n.read) writeNote(pathOf(n.id), toFile({ ...n, read: true }))
      } else if (op === 'dismiss') removeNote(pathOf(String(id)))
      else if (op === 'clear') for (const n of items) removeNote(pathOf(n.id))
      else out = { error: 'op is add, read, readAll, dismiss or clear' }
    },
    'changing the notifications',
  )
  if (!out.error && !out.same) pushPatch({ notifications: { items: readNotifications() } })
  return out
}

/** The hub tells the open windows about a change (state_patch). */
export const setNotificationPush = (fn) => {
  pushPatch = fn
}

/** A question that was waiting when the server stopped can no longer be answered: take it out of the bell. */
export function expireApprovals() {
  withLock(
    'notifications',
    () => {
      for (const n of readNotifications()) if (n.approvalId) removeNote(pathOf(n.id))
    },
    'clearing approvals that cannot be answered',
  )
}
