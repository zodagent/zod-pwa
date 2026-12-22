// ── Backing up to the person's Git repository by itself, in the background ──────────────────────────────────────────────────────────
// When a repository is linked (backup/git-sync.js), Zod pushes a backup now and then without being asked: a short while after it starts, and
// then whenever something under the data folder has changed since the last one, at most every few minutes. Nothing is asked of the person: Git
// signs in the way it already does on this computer; a failure waits and tries again later (longer each time) and is told once in the bell, not on
// every try. One at a time. Off with the setting gitAutoSync (on by default once a repository is linked).
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { chatsDir } from '../core/chat-store.js'
import { configFolder, dataFolder } from '../core/data-root.js'
import { say } from '../core/feedback.js'
import { readJson, writeJson } from '../core/files.js'
import { createLogger } from '../core/logger.js'
import { addNotification } from '../core/notifications.js'
import { appSettings } from '../core/settings.js'
import { isLinked, push } from './git-sync.js'

const log = createLogger('GitAuto')
const FIRST_MS = 90_000 // after the app starts
const EVERY_MS = 5 * 60_000 // how often it looks
const MAX_WAIT_MS = 60 * 60_000 // the longest it waits after failures
const RUN_MS = 15 * 60_000 // one backup never takes longer than this: a hung Git must not keep every later one from starting

const stateFile = () => join(configFolder(), 'git-backup', 'auto.json')
const read = () => readJson(stateFile(), {}) || {}
const save = (patch) => writeJson(stateFile(), { ...read(), ...patch }, 0o600)

/** The newest change (ms) in a folder, looking through everything under it; temporary files do not count. */
export function newestChange(dir, depth = 6) {
  let newest = 0
  let names = []
  try {
    names = readdirSync(dir, { withFileTypes: true })
  } catch {
    return 0
  }
  for (const e of names) {
    if (e.name.endsWith('.tmp') || e.name === '.history') continue
    const full = join(dir, e.name)
    try {
      if (e.isDirectory()) newest = Math.max(newest, depth > 0 ? newestChange(full, depth - 1) : 0)
      else newest = Math.max(newest, statSync(full).mtimeMs)
    } catch {
      /* gone while looking */
    }
  }
  return newest
}

/**
 * Whether anything the person's files hold changed after `since` (ms): the workspace and the chats. Not the bell (workspace/notifications): the backup
 * itself writes a line there ("Backing up…", "Backed up"), which would make every push look like a change and push again for ever. Not state/: the
 * window rewrites that all the time.
 */
export const changedSince = (since) => {
  const ws = join(dataFolder(), 'workspace')
  let newest = newestChange(chatsDir())
  let names = []
  try {
    names = readdirSync(ws, { withFileTypes: true })
  } catch {
    /* no workspace yet */
  }
  for (const e of names) {
    if (e.name === 'notifications' || e.name.endsWith('.tmp')) continue
    const full = join(ws, e.name)
    try {
      newest = Math.max(newest, e.isDirectory() ? newestChange(full) : statSync(full).mtimeMs)
    } catch {
      /* gone while looking */
    }
  }
  return newest > since
}

/** What the settings page shows: is it on, when it last worked, and the last problem. */
export const autoStatus = () => {
  const s = read()
  return {
    on: appSettings().gitAutoSync !== false,
    lastAt: s.lastAt ? new Date(s.lastAt).toISOString() : '',
    lastError: s.error || '',
  }
}

let running = false
const LEASE_MS = 15 * 60 * 1000
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
/** Another Zod running on this same folder is doing the backup right now (each one used to try, and a copy running older code failed what the new one did). */
const heldElsewhere = (s, now) =>
  s.lease && s.lease.pid !== process.pid && alive(s.lease.pid) && now - s.lease.at < LEASE_MS

/** One look: push when linked, switched on, and something changed. Never throws. Returns what it did ('skipped' | 'pushed' | 'failed'). */
export async function syncOnce({
  now = Date.now(),
  force = false,
  retry = false,
  limitMs = RUN_MS,
  linked = isLinked,
  send = push,
} = {}) {
  if (running) return 'skipped'
  const s = read()
  if (!linked() || appSettings().gitAutoSync === false || heldElsewhere(s, now)) return 'skipped'
  if (s.waitUntil && now < s.waitUntil && !force && !retry) return 'skipped' // `retry`: a start of the app tries again at once, whatever was waiting
  if (!force && s.lastAt && !changedSince(s.lastAt)) return 'skipped'
  running = true
  save({ lease: { pid: process.pid, at: Date.now() } })
  // a retry after a failure is quiet: the bell already said what is wrong, and a "Backing up…" line that was never finished (it was, every hour,
  // for days) is worse than none. A first try says so, and always ends what it began.
  const announce = !(s.fails > 0)
  if (announce) say('Backing up to Git…', 'progress')
  const started = Date.now()
  let timer
  try {
    const sent = await Promise.race([
      send(),
      new Promise((_, no) => {
        timer = setTimeout(
          () => no(new Error('the Git backup took too long and was stopped; it tries again later')),
          limitMs,
        )
      }),
    ])
    save({ lastAt: started, error: '', fails: 0, waitUntil: 0, told: '' })
    say(s.error ? 'Git backup works again: your files are backed up' : 'Backed up to Git', 'success', {
      keep: !!s.error,
    })
    // files left out because a key is written in them: said once for each different list, so it is not repeated at every backup
    const left = (sent?.warnings || []).filter((w) => /left out of the backup/.test(w))
    const sig = left.join('|')
    if (left.length && sig !== s.toldLeftOut) {
      save({ toldLeftOut: sig })
      addNotification({
        title: `${left.length === 1 ? 'A file was' : `${left.length} files were`} left out of the Git backup`,
        body: left.join('\n'),
        tone: 'warning',
      })
    } else if (!left.length && s.toldLeftOut) save({ toldLeftOut: '' })
    return 'pushed'
  } catch (e) {
    const error = String(e?.message || e)
    const fails = (s.fails || 0) + 1
    save({ error, fails, waitUntil: Date.now() + Math.min(MAX_WAIT_MS, EVERY_MS * 2 ** (fails - 1)) })
    log.warn('the automatic Git backup failed', { error })
    // a try that announced itself ends with a line that stops its spinner (and is the bell's note); a quiet retry only speaks for a new problem
    if (announce) {
      save({ told: error })
      say('Git backup could not run', 'warning', { detail: error })
    } else if (error !== s.told) {
      save({ told: error })
      addNotification({ title: 'Git backup could not run', body: error, tone: 'warning' })
    }
    return 'failed'
  } finally {
    clearTimeout(timer)
    running = false
    save({ lease: null })
  }
}

/** Start looking, now and then, for as long as the app runs. Returns a function that stops it. */
export function startGitAutoSync() {
  const first = setTimeout(() => void syncOnce({ retry: true }), FIRST_MS)
  const every = setInterval(() => void syncOnce(), EVERY_MS)
  first.unref?.()
  every.unref?.()
  return () => {
    clearTimeout(first)
    clearInterval(every)
  }
}
