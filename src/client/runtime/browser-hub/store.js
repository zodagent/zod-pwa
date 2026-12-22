// The browser hub's files: the same one files API the server has (chats/..., workspace/...), kept in this browser (IndexedDB) or in memory (tests).
// A file is { text, mtime }; a folder is just the beginning of other files' names.

export function memoryAdapter() {
  const m = new Map()
  return {
    get: async (k) => m.get(k) ?? null,
    put: async (k, v) => void m.set(k, v),
    del: async (k) => void m.delete(k),
    keys: async () => [...m.keys()],
  }
}

/** IndexedDB, one object store, the path is the key. */
export function idbAdapter(name = 'zod-browser-files') {
  let dbp = null
  const open = () =>
    (dbp ||= new Promise((res, rej) => {
      const r = indexedDB.open(name, 1)
      r.onupgradeneeded = () => r.result.createObjectStore('files')
      r.onsuccess = () => res(r.result)
      r.onerror = () => rej(r.error)
    }))
  const run = async (mode, fn) => {
    const db = await open()
    return new Promise((res, rej) => {
      const t = db.transaction('files', mode)
      const req = fn(t.objectStore('files'))
      t.oncomplete = () => res(req?.result ?? null)
      t.onerror = () => rej(t.error)
      t.onabort = () => rej(t.error)
    })
  }
  return {
    get: (k) => run('readonly', (s) => s.get(k)),
    put: (k, v) => run('readwrite', (s) => s.put(v, k)),
    del: (k) => run('readwrite', (s) => s.delete(k)),
    keys: async () => (await run('readonly', (s) => s.getAllKeys())) || [],
  }
}

const norm = (p) => String(p).replace(/^\/+|\/+$/g, '')

export function createFileStore(adapter = memoryAdapter()) {
  return {
    async read(path) {
      const r = await adapter.get(norm(path))
      return r ? r.text : null
    },
    async write(path, text) {
      await adapter.put(norm(path), { text: String(text), mtime: Date.now() })
    },
    /** A file, or a folder with everything in it. */
    async remove(path) {
      const p = norm(path)
      for (const k of await adapter.keys()) if (k === p || k.startsWith(`${p}/`)) await adapter.del(k)
    },
    /** [{ name, dir, size, mtime }] of a folder's direct entries, by name ([] when it is not there). */
    async list(dir) {
      const d = norm(dir)
      const prefix = d ? `${d}/` : ''
      const seen = new Map()
      for (const k of await adapter.keys()) {
        if (!k.startsWith(prefix)) continue
        const rest = k.slice(prefix.length)
        const slash = rest.indexOf('/')
        if (slash < 0) {
          const r = await adapter.get(k)
          if (r) seen.set(rest, { name: rest, dir: false, size: r.text.length, mtime: r.mtime })
        } else {
          const n = rest.slice(0, slash)
          if (!seen.has(n)) seen.set(n, { name: n, dir: true, size: 0, mtime: 0 })
        }
      }
      return [...seen.values()].sort((a, b) => (a.name < b.name ? -1 : 1))
    },
  }
}
