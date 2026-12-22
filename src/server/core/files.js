// ── Plain files: read, write whole, append a line, and a lock for the few writes that read first ──────────────────────────────────────
// Everything Zod keeps is an ordinary file in one visible tree (see data-root.js). A read never takes a lock and always sees a whole file: a
// write goes to a temporary file in the same folder and is renamed over the old one, so a crash leaves the old version or the new one, never
// half, and a worker thread and the main thread can never interleave two writes to one file.
// A write that depends on what is there (read, change, write back) takes a lock first: a lock is a folder made with mkdir (atomic, works
// across threads and processes) under <data>/locks, and it says who took it and when, so anyone can see who is editing what. A lock that
// outlives its lease belongs to a dead writer and is taken over.
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { dataFolder } from './data-root.js'

const LEASE_MS = 20_000
const WAIT_MS = 15_000

const sleepBuf = new Int32Array(new SharedArrayBuffer(4))
/** Wait without spinning, in a thread that is allowed to block (the server and its workers are). */
const pause = (ms) => Atomics.wait(sleepBuf, 0, 0, ms)

/** A name that is safe as one file name: letters, digits and . _ - stay, anything else becomes _ (no folders, nothing that climbs out). */
export const fileName = (name) => {
  const s = String(name ?? '').replace(/[^A-Za-z0-9._-]/g, '_')
  return /^\.*$/.test(s) ? '_' : s.slice(0, 160)
}

export function readText(path) {
  try {
    return readFileSync(path, 'utf8')
  } catch (e) {
    if (e?.code === 'ENOENT') return null
    throw e
  }
}

/** The JSON in a file, or `fallback` when there is no file or it is not JSON. */
export function readJson(path, fallback = null) {
  try {
    const t = readText(path)
    return t === null ? fallback : (JSON.parse(t) ?? fallback)
  } catch {
    return fallback
  }
}

/** Write a whole file so that a reader sees the old text or the new text, never part of either. */
/** `mode` (0o600) makes a private file: the folders made for it are 0o700, so only this user can list or read them. */
export function writeAtomic(path, text, mode) {
  mkdirSync(dirname(path), mode ? { recursive: true, mode: 0o700 } : { recursive: true })
  const tmp = `${path}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`
  const fd = mode ? openSync(tmp, 'w', mode) : openSync(tmp, 'w')
  try {
    writeSync(fd, text)
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
  renameSync(tmp, path)
}

export const writeJson = (path, value, mode) => writeAtomic(path, `${JSON.stringify(value, null, 1)}\n`, mode)

/** Add one line to a file (a log that only grows). One small write is atomic enough for lines under the pipe size on every platform we run on. */
export function appendLine(path, line) {
  mkdirSync(dirname(path), { recursive: true })
  const fd = openSync(path, 'a')
  try {
    writeSync(fd, `${line}\n`)
  } finally {
    closeSync(fd)
  }
}

export function removeFile(path) {
  rmSync(path, { force: true })
}

export function listFiles(dir) {
  try {
    return readdirSync(dir).filter((n) => !n.endsWith('.tmp'))
  } catch (e) {
    if (e?.code === 'ENOENT') return []
    throw e
  }
}

function mtimeOf(path) {
  try {
    return statSync(path).mtimeMs
  } catch {
    return 0
  }
}

const lockRoot = () => join(dataFolder(), 'locks')
const who = () => `pid:${process.pid}`

/** Everyone who holds a lock right now: what, who, why, since when. Reading never blocks. */
export function locks() {
  return listFiles(lockRoot()).map((name) => {
    let info = {}
    try {
      info = JSON.parse(readText(join(lockRoot(), name, 'who')) || '{}')
    } catch {
      /* a lock being written */
    }
    return { name, ...info }
  })
}

function take(name, why) {
  const dir = join(lockRoot(), fileName(name))
  mkdirSync(lockRoot(), { recursive: true })
  const started = Date.now()
  for (;;) {
    try {
      mkdirSync(dir)
      writeFileSync(
        join(dir, 'who'),
        JSON.stringify({ by: who(), why: why || '', since: Date.now(), expires: Date.now() + LEASE_MS }),
      )
      return dir
    } catch (e) {
      if (e?.code !== 'EEXIST') throw e
      // a lock whose lease ran out belongs to a writer that died: take it over
      let info = null
      try {
        info = JSON.parse(readText(join(dir, 'who')) || 'null')
      } catch {
        /* written a moment ago */
      }
      const since = info?.since || mtimeOf(dir)
      // the lock was released between our two looks (no holder, no folder): take it again. Reading that as "a very old lock" removed a lock
      // another writer had just taken, and two writers then held it at once (a lost update, seen under load)
      if (!since) continue
      if (Date.now() - since > LEASE_MS) {
        try {
          rmSync(dir, { recursive: true, force: true })
        } catch {
          /* someone else took it over first */
        }
        continue
      }
      if (Date.now() - started > WAIT_MS)
        throw new Error(`"${name}" is being edited by ${info?.by || 'someone'}${info?.why ? ` (${info.why})` : ''}`)
      pause(4)
    }
  }
}

function release(dir) {
  try {
    rmSync(join(dir, 'who'), { force: true })
    rmdirSync(dir)
  } catch {
    /* already taken over */
  }
}

/** Run `fn` while holding the lock `name`. Writers to the same thing wait their turn; readers never do. */
export function withLock(name, fn, why) {
  const dir = take(name, why)
  try {
    return fn()
  } finally {
    release(dir)
  }
}
