// ── zod_health, zod_tidy, icm_read, icm_note: the agent looking after Zod itself ─────────────────────────────────────────────────────────
// Zod keeps a few things the person never has to think about: notifications that pile up, old records of the agent's own work, settings backups.
// These four tools let the agent check on them and keep them in order, and read and add to the ICM (the files the agent's own work is kept in:
// state/journal, state/experience, state/objectives and state/decisions) so it can learn from what it did before.
//   zod_health   read-only: how big each folder is, how many chats, routines and notifications, what is stale, the disk
//   zod_tidy     removes old notifications, old experience records and old settings backups; says what it would do unless apply is true
//   icm_read     list, read, tail or search the ICM files
//   icm_note     append one line to the ICM (an objective, a decision with its reason, something learned)
// Nothing here touches chats, routines, secrets or settings; a record is clipped and redacted before it is written, and a name can never leave state/.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statfsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { defineTool, Type } from '../../engine/define.js'
import { dataFolder, statePath } from '../core/data-root.js'
import { notificationsOp, readNotifications } from '../core/notifications.js'
import { redact } from '../core/redact.js'

const text = (value, isError = false) => ({
  output: [{ type: /** @type {const} */ ('text'), text: typeof value === 'string' ? value : JSON.stringify(value) }],
  isError,
})
const DAY = 86_400_000
const KINDS = ['journal', 'experience', 'objectives', 'decisions']
const SAFE = /^[A-Za-z0-9._-]+$/
const READ_CAP = 20_000
const NOTE_CAP = 2_000

const ls = (dir) => {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}
/** Bytes in a folder, counted down to a depth (a runaway tree costs nothing). */
function sizeOf(dir, depth = 4) {
  let n = 0
  for (const name of ls(dir)) {
    const p = join(dir, name)
    try {
      const s = statSync(p)
      n += s.isDirectory() ? (depth > 0 ? sizeOf(p, depth - 1) : 0) : s.size
    } catch {
      /* gone while counting */
    }
  }
  return n
}
const mb = (b) => Math.round((b / 1_048_576) * 10) / 10

/** How things are: sizes, counts and what is stale. Pure reads. */
export function health() {
  const root = dataFolder()
  const notes = readNotifications()
  const exp = ls(statePath('experience')).filter((f) => f.endsWith('.jsonl'))
  const oldest = (n) => (n.length ? Math.floor((Date.now() - Math.min(...n.map((x) => x.at || Date.now()))) / DAY) : 0)
  let free = null
  try {
    const f = statfsSync(root)
    free = {
      freeGB: Math.round((f.bavail * f.bsize) / 1e8) / 10,
      usedPercent: Math.round((1 - f.bavail / f.blocks) * 100),
    }
  } catch {
    /* not readable here */
  }
  return {
    dataFolder: root,
    sizesMB: {
      workspace: mb(sizeOf(join(root, 'workspace'))),
      state: mb(sizeOf(join(root, 'state'))),
      locks: mb(sizeOf(join(root, 'locks'))),
    },
    counts: {
      chats: ls(join(root, 'workspace', 'chats')).length,
      routines: ls(join(root, 'workspace', 'routines')).length,
      notifications: notes.length,
      unreadNotifications: notes.filter((n) => !n.read).length,
      experienceDays: exp.length,
      journalRuns: ls(statePath('journal')).length,
      settingsBackups: ls(statePath()).filter((f) => f.startsWith('settings-backup-')).length,
    },
    stale: {
      oldestNotificationDays: oldest(notes),
      readNotificationsOver30Days: notes.filter((n) => n.read && Date.now() - (n.at || 0) > 30 * DAY).length,
      experienceFilesOver30Days: exp.filter((f) => Date.now() - statSync(statePath('experience', f)).mtimeMs > 30 * DAY)
        .length,
    },
    disk: free,
    advice: [
      notes.length > 300
        ? 'Many notifications: zod_tidy { what: "notifications" } removes the read ones older than 30 days.'
        : '',
      exp.length > 60 ? 'Many experience files: zod_tidy { what: "experience" } removes the old ones.' : '',
      free && free.usedPercent > 90 ? 'The disk is nearly full: tell the person.' : '',
    ].filter(Boolean),
  }
}

/** What would go, or what went: read notifications, experience files and settings backups past their age (the newest three backups always stay). */
export function tidy({ what = 'all', olderThanDays = 30, apply = false } = {}) {
  const days = Math.max(1, Math.min(3650, Number(olderThanDays) || 30))
  const cutoff = Date.now() - days * DAY
  const want = (k) => what === 'all' || what === k
  const out = { applied: !!apply, olderThanDays: days, notifications: 0, experienceFiles: 0, settingsBackups: 0 }
  if (want('notifications')) {
    const old = readNotifications().filter((n) => n.read && (n.at || 0) < cutoff)
    out.notifications = old.length
    if (apply) for (const n of old) notificationsOp({ op: 'dismiss', id: n.id })
  }
  if (want('experience')) {
    const old = ls(statePath('experience')).filter(
      (f) => f.endsWith('.jsonl') && SAFE.test(f) && statSync(statePath('experience', f)).mtimeMs < cutoff,
    )
    out.experienceFiles = old.length
    if (apply) for (const f of old) rmSync(statePath('experience', f), { force: true })
  }
  if (want('backups')) {
    const all = ls(statePath())
      .filter((f) => f.startsWith('settings-backup-') && SAFE.test(f))
      .sort()
    const old = all.slice(0, Math.max(0, all.length - 3)).filter((f) => statSync(statePath(f)).mtimeMs < cutoff)
    out.settingsBackups = old.length
    if (apply) for (const f of old) rmSync(statePath(f), { recursive: true, force: true })
  }
  return out
}

const kindOk = (k) => KINDS.includes(String(k))
const dayFile = () => `${new Date().toISOString().slice(0, 10)}.jsonl`

const safeFiles = (kind) =>
  ls(statePath(kind))
    .filter((f) => SAFE.test(f))
    .sort()

function icmSearch(kind, query) {
  const q = String(query || '').toLowerCase()
  if (q.length < 2) return { error: 'say what to search for (two letters or more)' }
  const hits = []
  for (const f of safeFiles(kind).reverse()) {
    let body = ''
    try {
      body = readFileSync(statePath(kind, f), 'utf8')
    } catch {
      continue
    }
    for (const line of body.split('\n'))
      if (line.toLowerCase().includes(q)) hits.push({ file: f, line: redact(line).slice(0, 400) })
    if (hits.length >= 20) break
  }
  return { query: q, hits: hits.slice(0, 20) }
}

function icmFile(kind, op, name, lines) {
  const file = name || (op === 'tail' ? safeFiles(kind).pop() : '')
  if (!file || !SAFE.test(file)) return { error: 'name a file from icm_read { op: "list" }' }
  const p = statePath(kind, file)
  if (!existsSync(p) || statSync(p).isDirectory()) return { error: `no file ${kind}/${file}` }
  const body = readFileSync(p, 'utf8')
  const n = Math.max(1, Math.min(200, Number(lines) || 40))
  const picked = op === 'tail' ? body.split('\n').filter(Boolean).slice(-n).join('\n') : body
  return { kind, file, text: redact(picked).slice(0, READ_CAP), clipped: picked.length > READ_CAP }
}

/** list | read | tail | search over the ICM files. */
export function icmRead({ op = 'list', kind, name, query, lines = 40 } = {}) {
  if (op === 'list') return Object.fromEntries(KINDS.map((k) => [k, safeFiles(k).slice(-30)]))
  if (!kindOk(kind)) return { error: `kind is one of ${KINDS.join(', ')}` }
  return op === 'search' ? icmSearch(kind, query) : icmFile(kind, op, name, lines)
}

/** Append one line to today's file of a kind: what the agent set out to do, decided and why, or learned. */
export function icmNote({ kind = 'experience', text: said, why = '', tags = [] } = {}) {
  if (!['experience', 'objectives', 'decisions'].includes(String(kind)))
    return { error: 'kind is experience, objectives or decisions' }
  const note = redact(String(said || ''))
    .trim()
    .slice(0, NOTE_CAP)
  if (!note) return { error: 'say what to note' }
  const dir = statePath(kind)
  mkdirSync(dir, { recursive: true })
  const line = {
    t: Date.now(),
    run: 'agent',
    note,
    ...(why ? { why: redact(String(why)).slice(0, NOTE_CAP) } : {}),
    ...(Array.isArray(tags) && tags.length ? { tags: tags.slice(0, 8).map((x) => String(x).slice(0, 40)) } : {}),
  }
  appendFileSync(join(dir, dayFile()), `${JSON.stringify(line)}\n`)
  return { ok: true, kind, file: dayFile() }
}

export const maintenanceTools = () => [
  defineTool({
    name: 'zod_health',
    replay: 'safe',
    description:
      'How Zod is doing: the size of its data folders, how many chats, routines and notifications there are, what is old enough to tidy, and the disk. Read-only. Use it before zod_tidy, or when the person asks if everything is fine.',
    parameters: Type.Object({}),
    async execute() {
      return text(health())
    },
  }),
  defineTool({
    name: 'zod_tidy',
    description:
      'Keep Zod tidy: remove read notifications, old experience records and old settings backups (the newest three stay) that are older than olderThanDays (default 30). what: notifications, experience, backups or all. It only says what it would remove unless apply is true. It never touches chats, routines, secrets or settings.',
    parameters: Type.Object({
      what: Type.Optional(Type.String({ description: 'notifications, experience, backups or all (default)' })),
      olderThanDays: Type.Optional(Type.Number()),
      apply: Type.Optional(Type.Boolean({ description: 'true to remove them; otherwise a preview' })),
    }),
    async execute(a) {
      return text(tidy(a))
    },
  }),
  defineTool({
    name: 'icm_read',
    replay: 'safe',
    description:
      "What did we try or decide before: read the ICM, the agent's own work files (kinds: journal, experience, objectives, decisions). op: list (what exists), tail (the last lines of the newest file of a kind), read (a whole file by name), search (a word across a kind). Use it to remember what was tried before and why.",
    parameters: Type.Object({
      op: Type.Optional(Type.String({ description: 'list, tail, read or search' })),
      kind: Type.Optional(Type.String({ description: 'journal, experience, objectives or decisions' })),
      name: Type.Optional(Type.String({ description: 'a file name from list' })),
      query: Type.Optional(Type.String()),
      lines: Type.Optional(Type.Number()),
    }),
    async execute(a) {
      const r = icmRead(a)
      return text(r, !!r.error)
    },
  }),
  defineTool({
    name: 'icm_note',
    description:
      'Remember this: note one line in the ICM, an objective you were given, a decision with its reason (why) ("remember I decided X"), or something you learned. kind: experience (default), objectives or decisions. Keep it short and never put a key, password or private detail in it.',
    parameters: Type.Object({
      kind: Type.Optional(Type.String({ description: 'experience, objectives or decisions' })),
      text: Type.String(),
      why: Type.Optional(Type.String()),
      tags: Type.Optional(Type.Array(Type.String())),
    }),
    async execute(a) {
      const r = icmNote(a)
      return text(r, !!r.error)
    },
  }),
]
