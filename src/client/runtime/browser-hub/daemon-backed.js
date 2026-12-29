// The hub's storage when the daemon is the one place data lives. The page keeps nothing of its own: every file (chats, settings, routines, memory, skills, ...) and every model key is
// the daemon's (zod-daemon hubstore.go), and what the hub reads is a working copy in memory that is filled from the daemon at every start and follows it while the page is open.
//
// What happens, in this order, the first time a browser that already holds data meets the daemon (and harmlessly every time after, when there is nothing left to move):
//   1. PWA -> daemon. Every file the browser holds is sent to the daemon. A file the daemon already has with the same content is left alone; one it has with other content is compared:
//      this browser's copy is newer: it replaces the daemon's (the daemon keeps the old one in its trash); the daemon's is newer: this browser's copy is kept beside it under imported/.
//   2. Verify. The daemon's index (a SHA-256 of each file) is read again, and each file sent must be there with the same hash. Anything missing or different stops here: nothing is deleted,
//      the browser's copy stays, and it tries again later.
//   3. Only then the browser's own store (IndexedDB) is emptied.
//   4. Daemon -> PWA. The daemon's files are read into the working copy (what changed since is told to the open window), and the model keys the same way.
// After that a write goes to the working copy and to the daemon (a short delay, then sent; an unsent write is kept and retried), a change made elsewhere reaches the page as a `store` event
// from the daemon, and a stream that was lost is caught up with a fresh index.
//
// Hub file touched for this: browser-hub is frozen for features, but this is the move of its storage into the daemon, not a feature; it goes when the hub itself moves into the daemon.

const OWNED_SECRETS = ['llmApiKey', 'decisionApiKey'] // the daemon holds these; the pairing token ('daemon') stays in the browser: it is what reaches the daemon at all
const FLUSH_MS = 250
const RETRY_MS = 4000
const BOOT_WAIT_MS = 4000 // how long the hub waits at start for the daemon's files before it goes on with what it has

export async function shaOf(text) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)))
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join('')
}

/**
 * legacy: the old browser adapter ({ get, put, del, keys }) whose files are moved; initial: the secrets the page held; persistSecret(k, v): the page's own copy of a secret (v '' clears it);
 * getApi(): (method, path, body) => Promise<{ status, json }> of the paired daemon, or null; emit(event): an event for the open window.
 */
export function createDaemonBacked({
  legacy,
  initial = {},
  persistSecret = (_k, _v) => {},
  getApi,
  emit = (_e) => {},
}) {
  const cache = new Map() // path -> { text, mtime }
  const known = new Map() // path -> the hash this copy and the daemon's agreed on
  const outbox = new Map() // path -> 'put' | 'del': written here, not yet sent
  const sec = { ...initial }
  const secretPending = new Set()
  const changed = new Set()
  let migrated = false
  let online = false
  let unsupported = false // a daemon without the store: the browser's own storage stays the home
  let syncing = null
  let busy = false // (a promise is not tested directly)
  let again = false
  let flushT = 0
  let retryT = 0
  let patchT = 0
  /** @type {(v?: any) => void} */
  let release = () => {}
  const ready = new Promise((r) => (release = r))

  async function call(method, path, body) {
    const f = getApi?.()
    if (!f) throw new Error('no daemon')
    const r = await f(method, path, body)
    if (!r || r.status >= 500) throw new Error('the daemon did not answer')
    return r
  }
  const getJson = async (path) => {
    const r = await call('GET', path)
    if (r.status === 404 && path.includes('/hub/index')) unsupported = true
    if (r.status !== 200 || !r.json?.ok) throw new Error(r.json?.error || `the daemon answered ${r.status}`)
    return r.json
  }
  const postJson = async (path, body) => {
    const r = await call('POST', path, body)
    if (r.status !== 200 || !r.json?.ok) throw new Error(r.json?.error || `the daemon answered ${r.status}`)
    return r.json
  }

  const announce = () => {
    if (!changed.size || patchT) return
    patchT = Number(
      setTimeout(() => {
        patchT = 0
        const files = [...changed]
        changed.clear()
        emit({ kind: 'state_patch', patch: { files } }) // the window reads the files again (a file changed outside it)
      }, 300),
    )
  }
  const retryLater = () => {
    online = false
    if (unsupported || retryT || !getApi?.()) return
    retryT = Number(
      setTimeout(() => {
        retryT = 0
        void syncAll()
      }, RETRY_MS),
    )
  }

  // ── sending ──
  async function flush(onlyDeletes = false) {
    for (const [path, op] of [...outbox]) {
      if (onlyDeletes && op !== 'del') continue
      try {
        const v = cache.get(path)
        if (op === 'del' || !v) {
          await postJson('/api/daemon/hub/remove', { path })
          known.delete(path)
        } else {
          const r = await postJson('/api/daemon/hub/put', { path, text: v.text })
          known.set(path, r.sha)
        }
        if (outbox.get(path) === op) outbox.delete(path)
      } catch {
        retryLater()
        return false
      }
    }
    return true
  }
  const queue = (path, op) => {
    outbox.set(path, op)
    if (!migrated || !getApi?.()) return // before the move, the move itself reconciles every file
    clearTimeout(flushT)
    flushT = Number(setTimeout(() => void flush(), FLUSH_MS))
  }

  // ── PWA -> daemon, verified ──
  /** Sends one file the daemon lacks or has other content for. Returns what was sent ({ target, sha, own, path }), or null when it is already there. */
  async function sendOne(path, v, d, report) {
    const sha = await shaOf(v.text)
    if (d?.sha === sha) {
      known.set(path, sha)
      report.verified++
      return null
    }
    const newer = !d || v.mtime > d.mtime
    const target = newer ? path : `imported/${path}.${v.mtime}`
    if (!newer) report.imported++
    const r = await postJson('/api/daemon/hub/put', { path: target, text: v.text, keep: !!d && newer })
    if (r.sha !== sha) {
      report.failed.push(path)
      return null
    }
    report.uploaded++
    return { target, sha, own: newer, path }
  }
  async function moveUp(byPath, report) {
    const sent = []
    for (const [path, v] of [...cache]) {
      const one = await sendOne(path, v, byPath.get(path), report)
      if (one) sent.push(one)
    }
    const after = new Map(((await getJson('/api/daemon/hub/index')).files || []).map((f) => [f.path, f]))
    for (const s of sent) {
      if (after.get(s.target)?.sha !== s.sha) report.failed.push(s.path)
      else {
        report.verified++
        if (s.own) known.set(s.path, s.sha)
      }
    }
    return report.failed.length === 0
  }

  // ── daemon -> PWA ──
  async function pullOne(path) {
    const r = await getJson(`/api/daemon/hub/file?path=${encodeURIComponent(path)}`)
    cache.set(path, { text: r.text, mtime: r.mtime })
    known.set(path, r.sha)
    changed.add(path)
  }
  async function moveDown(byPath, report) {
    for (const d of byPath.values()) {
      if (outbox.has(d.path)) continue
      const have = cache.get(d.path)
      if (have && known.get(d.path) === d.sha) continue
      if (have && (await shaOf(have.text)) === d.sha) {
        known.set(d.path, d.sha)
        continue
      }
      await pullOne(d.path)
      report.pulled++
    }
    for (const k of [...cache.keys()])
      if (!byPath.has(k) && !outbox.has(k)) {
        cache.delete(k) // it was deleted elsewhere
        known.delete(k)
        changed.add(k)
        report.removed++
      }
    announce()
  }

  // ── the model keys ──
  async function syncSecrets() {
    const names = (await getJson('/api/daemon/hub/secrets')).names || []
    for (const k of OWNED_SECRETS) {
      if (sec[k]) {
        await postJson('/api/daemon/hub/secret', { name: k, value: sec[k] })
        const back = await getJson(`/api/daemon/hub/secret?name=${k}`)
        if (back.value === sec[k]) persistSecret(k, '') // the daemon has it: the browser's copy goes
        secretPending.delete(k)
      } else if (names.includes(k)) sec[k] = (await getJson(`/api/daemon/hub/secret?name=${k}`)).value || ''
    }
  }

  const indexOf = async () => new Map(((await getJson('/api/daemon/hub/index')).files || []).map((f) => [f.path, f]))

  /** The one-time move of what the browser holds. Returns false when a file did not verify (nothing was deleted), true once the browser's own store is emptied. */
  async function moveAll(byPath, report) {
    if (!(await moveUp(byPath, report))) {
      emit({ kind: 'daemon_sync', ok: false, ...report })
      retryLater()
      return false
    }
    migrated = true
    outbox.clear()
    for (const k of await legacy.keys()) await legacy.del(k) // verified on the daemon: the browser keeps nothing
    return true
  }

  async function syncOnce() {
    if (!getApi?.() || unsupported) return { online: false }
    let byPath
    try {
      byPath = await indexOf()
    } catch {
      retryLater()
      return { online: false }
    }
    online = true
    const report = { uploaded: 0, verified: 0, imported: 0, pulled: 0, removed: 0, failed: [] }
    try {
      if (!(await flush(!migrated))) return { online: false }
      if (!migrated) {
        if (!(await moveAll(byPath, report))) return report
        byPath = await indexOf()
      }
      await moveDown(byPath, report)
      await syncSecrets()
    } catch {
      retryLater()
      return { online: false }
    }
    if (report.uploaded || report.imported || report.pulled) emit({ kind: 'daemon_sync', ok: true, ...report })
    return report
  }
  function syncAll() {
    if (busy) {
      again = true
      return syncing
    }
    busy = true
    syncing = syncOnce().finally(() => {
      busy = false
      syncing = null
      if (again) {
        again = false
        void syncAll()
      }
    })
    return syncing
  }

  const adapter = {
    get: async (k) => {
      await ready
      return cache.get(k) ?? null
    },
    keys: async () => {
      await ready
      return [...cache.keys()]
    },
    put: async (k, v) => {
      await ready
      cache.set(k, v)
      if (!migrated) legacy.put(k, v).catch(() => {}) // not on the daemon yet: the browser's store still keeps it
      queue(k, 'put')
    },
    del: async (k) => {
      await ready
      cache.delete(k)
      if (!migrated) legacy.del(k).catch(() => {})
      queue(k, 'del')
    },
  }

  const secrets = {
    get: (k) => sec[k] || '',
    set: (k, v) => {
      sec[k] = v
      if (!OWNED_SECRETS.includes(k)) {
        persistSecret(k, v)
        if (k === 'daemon') void syncAll() // just paired: the move begins
        return
      }
      persistSecret(k, v) // kept in the browser only until the daemon has it
      secretPending.add(k)
      void (async () => {
        try {
          await postJson('/api/daemon/hub/secret', { name: k, value: v })
          persistSecret(k, '')
          secretPending.delete(k)
        } catch {
          retryLater()
        }
      })()
    },
  }

  return {
    adapter,
    secrets,
    /** Loads what the browser holds, tries the daemon (the hub waits for it, a few seconds at most), then lets the hub read. */
    async start() {
      try {
        for (const k of await legacy.keys()) {
          const v = await legacy.get(k)
          if (v) cache.set(k, v)
        }
      } catch {}
      await Promise.race([syncAll(), new Promise((r) => setTimeout(r, BOOT_WAIT_MS))])
      release()
    },
    sync: syncAll,
    /** What the daemon says on its stream: 'open' (a stream began or came back: read the index again) or 'store' with { op, path, sha }. */
    async onEvent(name, data) {
      if (name === 'open') return void syncAll()
      if (name !== 'store' || !data?.path || !migrated || outbox.has(data.path)) return
      try {
        if (data.op === 'del') {
          if (cache.delete(data.path)) {
            known.delete(data.path)
            changed.add(data.path)
            announce()
          }
        } else if (known.get(data.path) !== data.sha) {
          await pullOne(data.path)
          announce()
        }
      } catch {
        retryLater()
      }
    },
    status: () => ({ online, migrated, pending: outbox.size + secretPending.size, unsupported, files: cache.size }),
  }
}
