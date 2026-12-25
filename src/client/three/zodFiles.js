// ── The canvas reads what Zod keeps straight from its files ─────────────────────────────────────────────────────────────────────────
// Chats, routines, settings and notifications are plain files in workspace/ (see src/zod/CONTRACT.md). The window lists and reads them through
// the one files API (GET/PUT/DELETE /api/files/<path>) and parses them with the same shared modules the server writes them with.
import { fromMarkdown } from '../../shared/chat-markdown.js'
import { parseHeader, ROUTINE_ID } from '../../shared/routine.js'
import { computeNextRun, scheduleSummary } from '../../shared/schedule.js'
import { parseShortcuts } from '../../shared/shortcuts.js'

const enc = (path) => path.split('/').map(encodeURIComponent).join('/')

/** The files API on one server. `fetchImpl` and `base` are for tests; the window uses the defaults. */
export function createFiles(fetchImpl = (/** @type {Parameters<typeof fetch>} */ ...a) => fetch(...a), base = '') {
  const url = (path) => `${base}/api/files/${enc(path)}`
  return {
    /** The entries of a folder: [{ name, dir, size, mtime }] ([] when it is missing). */
    async list(dir) {
      const j = await (await fetchImpl(`${url(dir)}/`)).json()
      return j?.ok ? j.entries : []
    },
    /** A file as text, or null when there is none. */
    async read(path) {
      const r = await fetchImpl(url(path))
      return r.ok ? r.text() : null
    },
    write: async (path, text) => (await fetchImpl(url(path), { method: 'PUT', body: text })).json(),
    remove: async (path) => (await fetchImpl(url(path), { method: 'DELETE' })).json(),
  }
}

const readAll = (files, dir, names) => Promise.all(names.map((n) => files.read(`${dir}/${n}`).catch(() => null)))

/** Every chat as a run object, oldest first (what GET /api/state used to carry as `runs`). */
export async function readChats(files) {
  const names = (await files.list('chats')).filter((e) => e.name.endsWith('.md')).map((e) => e.name)
  const texts = await readAll(files, 'chats', names)
  const runs = []
  for (const t of texts) {
    try {
      const run = t ? fromMarkdown(t) : null
      if (run) runs.push(run)
    } catch {
      /* a file somebody is writing to: the next read has it */
    }
  }
  return runs.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
}

/** The settings in settings.json (the secrets are in private/ and never come here). */
export async function readSettings(files) {
  // asked for by name only when the folder lists it: a missing file would be a failed request in the console
  if (!(await files.list('workspace')).some((e) => e.name === 'settings.json')) return {}
  const text = await files.read('workspace/settings.json')
  try {
    return text === null ? {} : JSON.parse(text)
  } catch {
    return {}
  }
}

/** The projects: workspace/projects.json, { projects: [{ id, name, folder }], projOf: { chatId: projectId } } (null when there is none yet). */
export async function readProjects(files) {
  try {
    // asked for by name only when the folder lists it: a missing file would be a failed request in the console
    if (!(await files.list('workspace')).some((e) => e.name === 'projects.json')) return null
    const d = JSON.parse((await files.read('workspace/projects.json')) || 'null')
    return d && Array.isArray(d.projects) ? { projects: d.projects, projOf: d.projOf || {} } : null
  } catch {
    return null
  }
}

/** The keyboard shortcuts added to the window: workspace/shortcuts.json (the valid ones; [] when there is none). */
export async function readShortcuts(files) {
  try {
    if (!(await files.list('workspace')).some((e) => e.name === 'shortcuts.json')) return []
    return parseShortcuts(await files.read('workspace/shortcuts.json'))
  } catch {
    return []
  }
}

/** The notifications, newest first. */
export async function readNotifications(files) {
  const names = (await files.list('workspace/notifications')).filter((e) => e.name.endsWith('.json')).map((e) => e.name)
  const items = []
  for (const t of await readAll(files, 'workspace/notifications', names)) {
    try {
      const d = JSON.parse(t || '')
      if (d?.id) items.push({ ...d, id: String(d.id), title: String(d.title ?? ''), body: String(d.body ?? '') })
    } catch {
      /* a half-written file: the next read has it */
    }
  }
  return items.sort((a, b) => (b.at || 0) - (a.at || 0))
}

// the clock's note of the last runs: state/routines/<id>.json ({ runs: [{ startedAt, finishedAt, status, result | error, session }] }, newest first)
const runsOf = async (files, id, limit = 100) => {
  try {
    const doc = JSON.parse(await files.read(`state/routines/${id}.json`))
    return (Array.isArray(doc?.runs) ? doc.runs : []).slice(0, limit)
  } catch {
    return [] // no run yet
  }
}

/** The routines in the shape the Routines page draws (what GET /api/schedules used to answer). */
export async function readRoutines(files) {
  const entries = await files.list('workspace/routines')
  const off = new Set(entries.filter((e) => e.name.endsWith('.off')).map((e) => e.name.slice(0, -4)))
  const mine = entries.filter((e) => e.name.endsWith('.js') && ROUTINE_ID.test(e.name.slice(0, -3)))
  const out = await Promise.all(
    mine.map(async (e) => {
      const id = e.name.slice(0, -3)
      const source = await files.read(`workspace/routines/${e.name}`)
      if (source === null) return null
      const head = parseHeader(source)
      const last = (await runsOf(files, id, 1))[0]
      const enabled = !off.has(id)
      let next = null
      if (head.schedule && enabled) {
        const lastAt = last ? Date.parse(last.startedAt) || 0 : 0
        const base = Math.max(lastAt, e.mtime || 0)
        next =
          head.schedule.mode === 'once'
            ? last && lastAt >= (e.mtime || 0)
              ? null
              : computeNextRun(head.schedule)
            : computeNextRun({ ...head.schedule, lastRunAt: base }, base)
      }
      return {
        id,
        title: id,
        when: head.when || '',
        what: head.what || '',
        ...(head.error ? { error: head.error } : {}),
        ...(head.schedule || {}),
        hasScript: true,
        enabled,
        status: last ? (last.status === 'ok' ? 'done' : 'error') : 'idle',
        summary: head.schedule ? scheduleSummary(head.schedule) : '',
        nextRunAt: next ? new Date(next).toISOString() : null,
        lastRunAt: last?.startedAt || null,
        lastResult: String(last?.result !== undefined ? JSON.stringify(last.result) : last?.error || '').slice(0, 200),
      }
    }),
  )
  return out.filter(Boolean).sort((a, b) => (a.id < b.id ? -1 : 1))
}

/** One routine's runs, newest first (what GET /api/schedules/history used to answer). */
export async function readHistory(files, id) {
  return {
    invocations: (await runsOf(files, id, 100)).map((x) => ({
      id: x.startedAt,
      startedAt: x.startedAt,
      finishedAt: x.finishedAt,
      status: x.status,
      session: x.session || '',
      result: x.status === 'ok' ? JSON.stringify(x.result ?? null) : x.error,
    })),
  }
}
