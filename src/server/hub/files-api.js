// ── The one files API: GET / PUT / DELETE /api/files/<path>, on the data folder ─────────────────────────────────────────────────────────
// Everything Zod keeps for a person is a plain file in workspace/ (chats, routines, settings, notifications) or state/ (small
// bookkeeping), so the canvas reads and writes those files itself instead of asking the server for each kind of thing.
//   GET    /api/files/<dir>/    a folder: { ok, path, entries: [{ name, dir, size, mtime }] } (names only; a missing folder is empty)
//   GET    /api/files/<file>    the file's bytes (404 when there is none)
//   PUT    /api/files/<file>    the request body, written whole and atomically (a reader sees the old file or the new one, never half)
//   DELETE /api/files/<path>    a file, or a folder with what is in it
// Confined: workspace/ and state/ can be read, only workspace/ can be written (state/ holds the permission table and the record of what
// was done, which are the app's to change, not the window's); private/ holds keys and tokens and locks/ the lock table: never reachable.
// No path climbs out of them
// (`..`, absolute paths, a link that points outside are all refused), and nothing is answered to a caller that is not at this computer.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { chatsDir } from '../core/chat-store.js'
import { dataFolder } from '../core/data-root.js'

const ROOTS = ['workspace', 'state', 'chats'] // chats/ is Pi's folder of chats (core/chat-store.js), read only here
const WRITABLE = ['workspace']
export const MAX_FILE_BYTES = 16 * 1024 * 1024

const TYPES = {
  md: 'text/markdown; charset=utf-8',
  js: 'text/plain; charset=utf-8',
  json: 'application/json; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
}

class Refused extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

/** The absolute path for `rel` (a path under the data folder), or a Refused. */
export function confine(rel, base = dataFolder(), write = false) {
  const parts = String(rel ?? '')
    .split('/')
    .filter(Boolean)
  if (!parts.length) throw new Refused('name a file or a folder under workspace/ or state/')
  if (parts.some((p) => p === '.' || p === '..' || p.includes('\0') || p.includes('\\') || /^[A-Za-z]:/.test(p)))
    throw new Refused('that path is not inside the data folder')
  if (!ROOTS.includes(parts[0])) throw new Refused(`only ${ROOTS.join(' and ')} can be reached here`, 403)
  if (write && !WRITABLE.includes(parts[0])) throw new Refused(`${parts[0]}/ can be read here, not changed`, 403)
  if (parts[0] === 'chats') return confineChats(parts, write)
  const root = resolve(base)
  const full = resolve(root, ...parts)
  if (full !== root && !full.startsWith(root + sep)) throw new Refused('that path is not inside the data folder')
  // a link inside the tree that points outside of it: look at the real place of the deepest part that exists
  let probe = full
  while (!existsSync(probe) && probe !== root) probe = dirname(probe)
  const realRoot = realpathSync(root)
  const real = realpathSync(probe)
  const top = join(realRoot, parts[0])
  if (probe !== root && real !== top && !real.startsWith(top + sep))
    throw new Refused('that path leaves the data folder', 403)
  return { full, parts }
}

function confineChats(parts, write) {
  if (write) throw new Refused('chats/ can be read here, not changed: the app keeps them', 403)
  const root = resolve(chatsDir())
  const full = resolve(root, ...parts.slice(1))
  if (full !== root && !full.startsWith(root + sep)) throw new Refused('that path is not inside the data folder')
  if (
    existsSync(full) &&
    !realpathSync(full).startsWith(realpathSync(root) + sep) &&
    realpathSync(full) !== realpathSync(root)
  )
    throw new Refused('that path leaves the data folder', 403)
  return { full, parts }
}

const typeOf = (name) => TYPES[name.split('.').pop().toLowerCase()] || 'application/octet-stream'

/** The names in a folder (no temporary files), each with its size and time. */
export function listDir(full) {
  if (!existsSync(full)) return []
  if (!lstatSync(full).isDirectory()) throw new Refused('that is a file, not a folder', 400)
  return readdirSync(full)
    .filter((n) => !n.endsWith('.tmp'))
    .map((name) => {
      try {
        const s = statSync(join(full, name))
        return { name, dir: s.isDirectory(), size: s.isDirectory() ? 0 : s.size, mtime: Math.round(s.mtimeMs) }
      } catch {
        return null // gone between the listing and the stat
      }
    })
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** Write whole, atomically: a temporary file next to the target, then a rename over it. */
export function writeWhole(full, bytes) {
  mkdirSync(dirname(full), { recursive: true })
  const tmp = `${full}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`
  try {
    writeFileSync(tmp, bytes)
    renameSync(tmp, full)
  } catch (e) {
    rmSync(tmp, { force: true })
    throw e
  }
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** Answer one request. `rel` is what follows /api/files/ (with its trailing slash, if any). */
export async function filesRoute(req, rel, { remote = false, base } = {}) {
  if (remote) return json({ ok: false, error: 'files are only available on the computer Zod runs on' }, 403)
  try {
    const wantsDir = rel.endsWith('/')
    const { full, parts } = confine(rel, base, req.method !== 'GET')
    if (req.method === 'GET') {
      if (!existsSync(full)) {
        return wantsDir
          ? json({ ok: true, path: parts.join('/'), entries: [] })
          : json({ ok: false, error: 'no such file' }, 404)
      }
      if (lstatSync(full).isDirectory() || wantsDir)
        return json({ ok: true, path: parts.join('/'), entries: listDir(full) })
      const file = Bun.file(full)
      return new Response(file, {
        headers: {
          'content-type': typeOf(parts[parts.length - 1]),
          'x-content-type-options': 'nosniff',
          'content-security-policy': 'sandbox',
        },
      })
    }
    if (req.method === 'PUT') {
      if (parts.length < 2) throw new Refused('write a file, not a top folder')
      if (wantsDir) throw new Refused('a file name cannot end with a slash')
      if (existsSync(full) && lstatSync(full).isDirectory()) throw new Refused('that is a folder')
      const length = Number(req.headers.get('content-length') || 0)
      if (length > MAX_FILE_BYTES) throw new Refused('that file is larger than 16 MB', 413)
      const bytes = new Uint8Array(await req.arrayBuffer())
      if (bytes.length > MAX_FILE_BYTES) throw new Refused('that file is larger than 16 MB', 413)
      writeWhole(full, bytes)
      return json({ ok: true, path: parts.join('/'), size: bytes.length })
    }
    if (req.method === 'DELETE') {
      if (parts.length < 2) throw new Refused('delete a file or a folder inside it, not a top folder')
      const there = existsSync(full)
      rmSync(full, { force: true, recursive: true })
      return json({ ok: true, removed: there })
    }
    return json({ ok: false, error: 'GET, PUT or DELETE' }, 405)
  } catch (e) {
    return json({ ok: false, error: String(e?.message || e) }, e?.status || 500)
  }
}
