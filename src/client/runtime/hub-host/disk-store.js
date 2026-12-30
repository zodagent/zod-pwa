// The hub's files on a disk folder, for a host that is not a browser (the daemon's sidecar). The same adapter shape as store.js (get/put/del/keys), so createFileStore works on it
// unchanged. The folder is the daemon's `hub/files`: one file per path, written atomically (a temp file named `.tmp-...` that the daemon ignores, then a rename).
// One hub per folder: nothing here locks across processes.
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'

/** A relative path that stays inside the folder, or null. */
function safe(root, rel) {
  const parts = String(rel)
    .replace(/\\/g, '/')
    .split('/')
    .filter((p) => p !== '')
  if (!parts.length || parts.some((p) => p === '.' || p === '..' || p.startsWith('.tmp-') || p.includes('\0')))
    return null
  return join(root, ...parts)
}

export function diskAdapter(root) {
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const walk = (dir, prefix, out) => {
    let names
    try {
      names = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of names) {
      if (e.name.startsWith('.tmp-')) continue
      if (e.isDirectory()) walk(join(dir, e.name), `${prefix}${e.name}/`, out)
      else if (e.isFile()) out.push(`${prefix}${e.name}`)
    }
  }
  return {
    async get(k) {
      const p = safe(root, k)
      if (!p) return null
      try {
        return { text: readFileSync(p, 'utf8'), mtime: statSync(p).mtimeMs }
      } catch {
        return null
      }
    },
    async put(k, v) {
      const p = safe(root, k)
      if (!p) throw new Error('that path is not allowed')
      mkdirSync(dirname(p), { recursive: true, mode: 0o700 })
      const tmp = join(dirname(p), `.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`)
      writeFileSync(tmp, v.text, { mode: 0o600 })
      renameSync(tmp, p)
    },
    async del(k) {
      const p = safe(root, k)
      if (p) rmSync(p, { force: true })
    },
    async keys() {
      const out = []
      walk(root, '', out)
      return out.map((k) => k.split(sep).join('/'))
    },
  }
}

/**
 * The model keys, in one private file shared with the daemon (its `hub/secrets.json`, a flat { name: value }). Read again when the file changes, because the daemon writes it too
 * when the app saves a key. `fixed` are values that come from the host's own environment and are never written down.
 */
export function fileSecrets(file, fixed = {}) {
  let seen = -1
  let cache = {}
  const load = () => {
    let m = -1
    try {
      m = statSync(file).mtimeMs
    } catch {}
    if (m !== seen) {
      seen = m
      try {
        cache = m < 0 ? {} : JSON.parse(readFileSync(file, 'utf8')) || {}
      } catch {
        cache = {}
      }
    }
    return cache
  }
  return {
    get: (k) => (k in fixed ? fixed[k] : String(load()[k] ?? '')),
    set(k, v) {
      if (k in fixed) return
      const next = { ...load() }
      if (v) next[k] = String(v)
      else delete next[k]
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
      const tmp = `${file}.tmp-${process.pid}`
      writeFileSync(tmp, JSON.stringify(next), { mode: 0o600 })
      renameSync(tmp, file)
      seen = -1
    },
  }
}
