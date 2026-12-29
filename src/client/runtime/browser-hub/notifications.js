// The bell: one small JSON file per notification in workspace/notifications/<id>.json, { id, kind, tone, title, body, at, read, sessionId, runId, link, ephemeral },
// written here (the page's own answer to /api/notifications/op) and pushed to the window as a state_patch. A result or a problem stays in the bell; a "now doing this…"
// (ephemeral) goes a minute later. What stays is also shown by the browser itself when the page is not in front and the person allowed it.
const DIR = 'workspace/notifications'
const CAP = 500
const SAME_UNREAD_MS = 10 * 60 * 1000
const STATUS_MS = 24 * 60 * 60 * 1000
/** Lines that only say how things stand: once a day is enough, read or not. */
const STATUS = /^Zod is up to date$/

/** Whether `n` is the same notification as the stored `o` again: same kind, title and words, and never a question that waits for an answer, a problem or a "now doing this". */
export function repeats(o, n) {
  if (
    o.ephemeral ||
    n.ephemeral ||
    n.kind === 'approval' ||
    o.kind !== n.kind ||
    o.title !== n.title ||
    o.body !== n.body
  )
    return false
  if (n.tone === 'error' || n.tone === 'warning') return false
  const dt = n.at - (o.at || 0)
  return STATUS.test(n.title) ? dt < STATUS_MS : !o.read && dt < SAME_UNREAD_MS
}

const pathOf = (id) => `${DIR}/${String(id).replace(/[^\w.-]/g, '_')}.json`

export function createNotifications({ files, emit, getSettings, raise = defaultRaise }) {
  async function read() {
    const out = []
    for (const e of await files.list(DIR)) {
      if (e.dir || !e.name.endsWith('.json')) continue
      try {
        const d = JSON.parse((await files.read(`${DIR}/${e.name}`)) || '')
        if (d?.id) out.push({ ...d, id: String(d.id), title: String(d.title ?? ''), body: String(d.body ?? '') })
      } catch {}
    }
    return out.sort((a, b) => (b.at || 0) - (a.at || 0))
  }
  const save = (n) => files.write(pathOf(n.id), JSON.stringify(n, null, 2))
  /** The same thing again: the stored one counts it and moves to the new time. */
  async function bump(old, n) {
    const item = { ...old, count: (old.count || 1) + 1, at: n.at }
    await save(item)
    return { ok: true, item, bumped: true }
  }
  const drop = (id) => files.remove(pathOf(id))

  async function add(item) {
    if (!item?.title) return { ok: false, error: 'a notification needs a title' }
    const items = await read()
    const now = Math.max(Date.now(), (items[0]?.at || 0) + 1) // newest first stays true for two notes in one millisecond
    const n = {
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
    }
    for (const old of items) if (old.ephemeral && n.at - (old.at || 0) > 60000) await drop(old.id) // what only said "now doing this" is not kept
    const top = items[0]
    if (top && top.kind === n.kind && top.title === n.title && n.at - top.at < 2000)
      return { ok: true, item: top, same: true }
    // the same thing again is one notification with a count, not another line: still unread within ten minutes, or a status line ("up to date") within a day
    const twin = items.find((o) => repeats(o, n))
    if (twin) return bump(twin, n)
    await save(n)
    for (const old of items.slice(CAP - 1)) await drop(old.id)
    if (!n.ephemeral && getSettings().notify !== false)
      raise(n.kind === 'approval' ? 'Zod needs your OK' : 'Zod', n.body ? `${n.title} — ${n.body}` : n.title)
    return { ok: true, item: n }
  }

  /** { op: 'add', item } | { op: 'read', id } | { op: 'readAll' } | { op: 'dismiss', id } | { op: 'clear' } */
  async function op(/** @type {any} */ { op: what, item, id } = {}) {
    let out = { ok: true }
    if (what === 'add') out = await add(item)
    else if (what === 'read' || what === 'readAll') {
      for (const n of await read()) if (!n.read && (what === 'readAll' || n.id === id)) await save({ ...n, read: true })
    } else if (what === 'dismiss') await drop(String(id))
    else if (what === 'clear') for (const n of await read()) await drop(n.id)
    else return { ok: false, error: 'op is add, read, readAll, dismiss or clear' }
    if (out.ok && !out.same) emit('', { kind: 'state_patch', patch: { notifications: { items: await read() } } })
    return out
  }
  return { op, add, read }
}

/** The browser's own notification, only when the person allowed it and the page is not in front. */
function defaultRaise(title, body) {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') return
    new Notification(title, { body: body.slice(0, 240), icon: './icon-192.png', tag: 'zod' })
  } catch {}
}

/** The line of a question that the bell shows: its first real line, without the numbering. */
export const headline = (text) =>
  String(text || '')
    .split('\n')
    .map((l) =>
      l
        .trim()
        .replace(/^\d+\.\s*/, '')
        .replace(/^Run on this computer:\s*/i, ''),
    )
    .find(Boolean)
    ?.slice(0, 160) || 'Zod needs your OK'

/** Work that used tools is a line in the bell that opens its chat (the answer's first words under it); null when nothing was done. */
export function finishedNote(run, prompt, runId) {
  const since = run.messages.slice(run.messages.findLastIndex((m) => m.role === 'user') + 1)
  if (!since.some((m) => m.toolRuns?.length)) return null
  const clip = (t, n) =>
    String(t || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, n)
  const last = run.messages.findLast((m) => m.role === 'assistant')
  return { title: clip(prompt, 60) || 'Work finished', body: clip(last?.text, 140), tone: 'success', sessionId: runId }
}
