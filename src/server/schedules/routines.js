// ── Routines: plain files, and the chat sessions their runs become ───────────────────────────────────────────────────────────────────
//   workspace/routines/<id>.js   the routine: ONE function, its first line `// <when> — <what it does>` (shared/routine.js)
//   workspace/routines/<id>.off  present = switched off (an empty file)
//   a run is a chat session of its own (kind cron): the request, then the result or the error, readable and continued like any chat
//   state/routines/<id>.json     the clock's bookkeeping: the last runs (when, how it went, which chat), newest first
// There is no runs folder. The clock (`tick`) is a loop over the files: a routine is due when its next time since its last run (or since the
// file was saved) has come. A run that was cut off records nothing, so the next tick simply runs it again.
//
// What may run: a routine runs on the clock only if the person has approved THIS file, the SHA-256 of its text (`approve`, kept in the
// the app's own store, never in the folder that is synced and backed up): change one character and it asks again. Even approved, a run with
// nobody watching can only use capabilities set to allow (script-routine.js).
import { createHash } from 'node:crypto'
import { parseHeader, ROUTINE_EXT, ROUTINE_ID, routineBody, routineProblem } from '../../shared/routine.js'
import { computeNextRun, scheduleSummary } from '../../shared/schedule.js'
import { setRoutineLookup } from '../capability/script.js'
import { updateRun } from '../chat/chat-files.js'
import { decisionPath, statePath } from '../core/data-root.js'
import { readJson, readText, removeFile, writeAtomic, writeJson } from '../core/files.js'
import { createLogger } from '../core/logger.js'
import { addNotification } from '../core/notifications.js'
import { once } from '../core/once.js'
import { readRoutineFile } from '../core/routine-files.js'
import * as folders from '../core/routine-folders.js'
import * as workspace from '../core/workspace.js'
import { runProgram } from './program-routine.js'
import { runRoutine } from './script-routine.js'

const log = createLogger('Routines')
const DIR = 'routines'
const extOf = (id) => ROUTINE_EXT.find((e) => workspace.read(`${DIR}/${id}.${e}`) != null) || 'js'
const file = (id, ext = extOf(id)) => `${DIR}/${id}.${ext}`
const offFile = (id) => `${DIR}/${id}.off`
const historyFile = (id) => statePath('routines', `${id}.json`)
const KEEP_RUNS = 30
/** A run's own chat session: the request, then the result (or why it failed), so it can be read and talked about like any chat. */
function runChat(r, record) {
  const stamp = new Date(record.startedAt)
  const id = `routine-${r.id}-${stamp.getTime().toString(36)}`
  const time = stamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const ok = record.status === 'ok'
  const body = ok
    ? typeof record.result === 'string'
      ? record.result
      : `\`\`\`json\n${JSON.stringify(record.result ?? null, null, 2)}\n\`\`\``
    : String(record.error)
  const secs = Math.max(1, Math.round((Date.parse(record.finishedAt) - stamp.getTime()) / 1000))
  updateRun(
    id,
    (run) => {
      run.type = 'cron'
      run.messages = [
        { role: 'user', mid: 'u1', time, text: `Run the routine ${r.id}` },
        {
          role: 'assistant',
          mid: 'a1',
          time,
          senderName: 'Zod',
          text: `${ok ? 'Finished' : 'Failed'} in ${secs}s.\n\n${body}`,
        },
      ]
    },
    {
      create: true,
      title: `${r.title || r.id} — ${stamp.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${time}`,
    },
  )
  return id
}
const remember = (id, record) => {
  const past = readJson(historyFile(id), {}).runs || []
  writeJson(historyFile(id), { runs: [record, ...past].slice(0, KEEP_RUNS) })
}
/** Writes a run down: its chat session, then the clock's note of it. Returns the chat id. */
function recordRun(r, record) {
  let session = ''
  try {
    session = runChat(r, record)
  } catch (e) {
    log.warn('a run could not be saved as a chat', { id: r.id, error: String(e?.message || e) })
  }
  remember(r.id, { ...record, ...(session ? { session } : {}) })
  return session
}
// what the person approved: <config>/decisions/approvals/routines/<id>.txt holds the hash of the exact file. It is outside the data folder so that a backup never
// takes it (a restored routine is approved again by the person) and a restore can never approve one
const approvalFile = (id) => decisionPath('approvals', 'routines', `${id}.txt`)
const MAX_RESULT = 4000

const sha256 = (text) => createHash('sha256').update(String(text)).digest('hex')
const iso = (ms) => new Date(ms).toISOString()
const idOf = (ref) => {
  const id = String(ref ?? '')
    .trim()
    .toLowerCase()
    .replace(/\.js$/, '')
  return ROUTINE_ID.test(id) ? id : ''
}

// ── approval of one exact file ──
// A routine that is a folder (core/routine-folders.js) is approved as the whole folder: its own hash covers every file in it.
/** Whether the person approved exactly this text for this routine. */
export const isApproved = (id, source) =>
  folders.isFolder(id) ? folders.isApproved(id) : (readText(approvalFile(id)) || '').trim() === sha256(source)
export const approve = (id, source) =>
  folders.isFolder(id) ? folders.approveFolder(id) : writeAtomic(approvalFile(id), `${sha256(source)}\n`, 0o600)

// ── the files ──
export const ids = () =>
  [
    ...workspace
      .list(DIR)
      .filter((n) => ROUTINE_EXT.some((e) => n.endsWith(`.${e}`)))
      .map((n) => n.slice(0, n.lastIndexOf('.')))
      .filter((id, i, all) => ROUTINE_ID.test(id) && all.indexOf(id) === i),
    ...folders.listFolders().map((f) => f.name),
  ].sort()

// a routine folder as the clock and the runner see it: its run.js is the function, its header says when it runs
const folderRoutine = (id) => {
  const f = folders.readFolder(id)
  if (!f) return null
  const body = workspace.read(`${DIR}/${id}/run.js`)
  const what = f.when || f.title
  return {
    id,
    folder: true,
    title: f.title,
    ext: 'js',
    enabled: f.on,
    source: body == null ? '' : `// ${f.runs || 'by hand'} — ${what}\nasync (input) => {\n${body}\n}`,
    hash: folders.folderHash(id),
    when: f.runs || 'by hand',
    what,
    schedule: body != null && f.runs ? f.schedule : null,
    ...(f.runs && !f.schedule ? { error: `"${f.runs}" is not a schedule` } : {}),
    powers: { on: f.on, hooks: f.hooks, commands: f.commands, tools: f.tools, off: f.off, words: !!f.body.trim() },
  }
}

/** One routine as its file says: { id, source, hash, when, what, schedule, enabled } (`error` when its first line is not a schedule). */
export function get(ref) {
  const id = idOf(ref)
  if (id && folders.isFolder(id)) return folderRoutine(id)
  const source = id ? workspace.read(file(id)) : null
  if (source == null) return null
  const head = parseHeader(source)
  return {
    id,
    source,
    hash: sha256(source),
    ext: extOf(id),
    enabled: workspace.read(offFile(id)) == null,
    ...head,
  }
}

/** The runs of a routine, newest first: [{ startedAt, finishedAt, status, result | error }] */
export function runs(ref, limit = 50) {
  const id = idOf(ref)
  if (!id) return []
  return (readJson(historyFile(id), {}).runs || []).slice(0, limit)
}

const running = once(() => new Map()) // id -> when this run began (this process: a run cut off by a restart is simply not here)
export const isRunning = (id) => running().has(id)

/** The next time it is due: after its last run (or since the file was saved); null when it never is (by hand, once and done, off). */
export function nextRunAt(r, last = runs(r.id, 1)[0]) {
  if (!r?.schedule || !r.enabled) return null
  const lastAt = last ? Date.parse(last.startedAt) || 0 : 0
  const saved = workspace.mtime(r.folder ? `${DIR}/${r.id}/run.js` : file(r.id))
  const base = Math.max(lastAt, saved)
  if (r.schedule.mode === 'once') return last && lastAt >= saved ? null : computeNextRun(r.schedule)
  return computeNextRun({ ...r.schedule, lastRunAt: base }, base)
}

/** What the window and the agent list: one routine in short. */
function view(r) {
  const last = runs(r.id, 1)[0]
  const next = nextRunAt(r, last)
  return {
    id: r.id,
    title: r.title || r.id,
    ...(r.folder ? { folder: true, powers: r.powers } : {}),
    when: r.when || '',
    what: r.what || '',
    ...(r.error ? { error: r.error } : {}),
    ...(r.schedule || {}),
    hasScript: !!r.source,
    enabled: r.enabled,
    approved: isApproved(r.id, r.source),
    status: running().has(r.id) ? 'running' : last ? (last.status === 'ok' ? 'done' : 'error') : 'idle',
    summary: r.schedule ? scheduleSummary(r.schedule) : '',
    nextRunAt: next ? iso(next) : null,
    lastRunAt: last?.startedAt || null,
    lastResult: String(last?.result !== undefined ? JSON.stringify(last.result) : last?.error || '').slice(0, 200),
  }
}

export const list = () =>
  ids()
    .map(get)
    .filter(Boolean)
    .map((r) => view(r))

// ── changing them ──
/** Keep a routine file. `approved`: the person has seen this exact text (they wrote it, or said Allow on its card). -> { routine } | { error } */
export function save({ id, source, on, approved = false, ext }) {
  const rid = idOf(id)
  if (!rid) return { error: 'the routine id is lower case letters, digits, - and _ (like late-orders)' }
  let text = source
  if (folders.isFolder(rid)) {
    // a routine folder is written file by file (saveFolder); here it can only be switched on or off
    if (source !== undefined) return { error: `${rid} is a routine folder: write its files with routines.save` }
    try {
      if (on !== undefined) folders.setOn(rid, on !== false)
    } catch (e) {
      return { error: String(e?.message || e) }
    }
    return { routine: view(get(rid)) }
  }
  if (text === undefined) {
    // only switching it on or off
    const have = get(rid)
    if (!have) return { error: `no routine "${id}"` }
    text = have.source
  } else {
    const kind = ROUTINE_EXT.includes(ext) ? ext : extOf(rid)
    const problem = routineProblem(String(text), kind)
    if (problem) return { error: problem }
    text = `${String(text).replace(/\r\n/g, '\n').trimEnd()}\n`
    if (workspace.read(file(rid, kind)) !== text) workspace.write(file(rid, kind), text)
  }
  if (on === false) workspace.write(offFile(rid), '')
  else if (on === true) workspace.remove(offFile(rid))
  if (approved) approve(rid, text)
  return { routine: view(get(rid)) }
}

export function toggle(ref) {
  const r = get(ref)
  if (!r) return { error: `no routine "${ref}"` }
  return save({ id: r.id, on: !r.enabled })
}

export function remove(ref) {
  const r = get(ref)
  if (!r) return { error: `no routine "${ref}"` }
  if (running().has(r.id)) return { error: 'stop the current run before deleting this routine' }
  if (r.folder) {
    removeFile(historyFile(r.id))
    return { deleted: folders.removeFolder(r.id, { by: 'person' }).removed }
  }
  workspace.remove(file(r.id))
  workspace.remove(offFile(r.id))
  removeFile(historyFile(r.id))
  removeFile(approvalFile(r.id))
  return { deleted: r.id }
}

// ── running them ──
const clip = (value) => {
  const text = JSON.stringify(value)
  return text !== undefined && text.length > MAX_RESULT ? `${text.slice(0, MAX_RESULT)}…` : value
}

/**
 * Run a routine now and save the run as a chat session of its own. `attended`: the person said Allow to what it will do (the card of routine_run), so its planned
 * changes may run; otherwise only what needs no one. -> { run } | { error }. The run is written when it ends, never before.
 * @param {string} ref
 * @param {{ attended?: boolean, input?: any, signal?: any, onEvent?: (e: any) => void }} [opts]
 */
export async function run(ref, { attended = false, input, signal, onEvent } = {}) {
  const r = get(ref)
  if (!r) return { error: `no routine "${ref}"` }
  if (r.error) return { error: r.error }
  if (!r.source) return { error: 'this routine has no run.js: it works through its words and hooks' }
  if (running().has(r.id)) return { error: 'it is already running' }
  const startedAt = Date.now()
  running().set(r.id, startedAt)
  let out
  try {
    // a program in another language has no plan to show: it runs only the exact file the person approved, attended or not
    out =
      r.ext !== 'js'
        ? isApproved(r.id, r.source)
          ? await runProgram({ id: r.id, ext: r.ext, dir: workspace.pathOf(DIR), input, signal })
          : { ok: false, error: 'this program has not been approved as it is now: approve it in Routines first' }
        : await runRoutine(r, { attended, input, signal, onEvent })
  } catch (e) {
    out = { ok: false, error: String(e?.message || e) }
  } finally {
    running().delete(r.id)
  }
  const finishedAt = Date.now()
  const record = {
    startedAt: iso(startedAt),
    finishedAt: iso(finishedAt),
    status: out.ok ? 'ok' : 'error',
    ...(out.ok ? { result: clip(out.value) } : { error: String(out.error || 'the run failed').slice(0, 1500) }),
  }
  const session = recordRun(r, record)
  // every run says how it went, in a line; pressing it opens the chat of the run
  const what = String(record.result ?? record.error ?? '').trim()
  addNotification({
    title: `${r.id} ${out.ok ? 'finished' : 'failed'}`,
    body: `${Math.max(1, Math.round((finishedAt - startedAt) / 1000))}s${what ? ` · ${what.slice(0, 300)}` : ''}`,
    tone: out.ok ? 'success' : 'error',
    ...(session ? { sessionId: session } : { link: `routine:${r.id}` }),
  })
  return { run: record, changes: out.changes || [] }
}

/** The routines whose time has come: on, scheduled, not running, and not due only by the clock of a file nobody approved. */
export const due = (now = Date.now()) =>
  ids()
    .map(get)
    .filter((r) => r?.schedule && r.enabled && !running().has(r.id))
    .filter((r) => {
      const at = nextRunAt(r)
      return at !== null && at <= now
    })

/**
 * The clock: start every due routine (without waiting for it). A file the person has not approved does not run: its run says so, once
 * for this occurrence, and the routine stays as it is.
 */
export function tick(now = Date.now()) {
  const started = []
  for (const r of due(now)) {
    if (!isApproved(r.id, r.source)) {
      const at = iso(now)
      recordRun(r, {
        startedAt: at,
        finishedAt: at,
        status: 'error',
        error:
          'this file has not been approved as it is now, so it did not run: save it from the window, or run it from a chat and allow it',
      })
      addNotification({
        title: `${r.id} needs your approval`,
        body: 'The file changed since you approved it, so it did not run. Open it and save it to approve.',
        tone: 'warning',
        link: `routine:${r.id}`,
      })
      continue
    }
    started.push(r.id)
    run(r.id).catch((e) => log.warn('a routine run failed to start', { id: r.id, error: String(e?.message || e) }))
  }
  return started
}

// a routine's function can be called by another routine (zod.routines.call): the host says where they are
// (the routines that ship with Zod, like check and version, are callable by name too, when the owner has none of that name)
setRoutineLookup((ref) => {
  const r = get(ref)
  if (r) return r.error ? null : { id: r.id, script: routineBody(r.source) }
  const shipped = readRoutineFile(idOf(ref))
  return shipped ? { id: shipped.name, script: routineBody(shipped.source) } : null
})
