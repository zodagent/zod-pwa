// The page's end of the hub when the daemon runs it (zod-daemon hubhost.go): the same few things the page needs from a hub (handle a request, the chat events, pair the daemon), over
// the daemon's own routes, with this browser's pairing token. Nothing is kept here: the files, the settings and the model keys are the daemon's. Used when the paired daemon says its
// hub is running; otherwise the page runs its own hub as before (worker.js / index.js), which is the fallback while the daemon's hub is new.
import { baseOf, createDaemonLink } from './daemon.js'

const EVENT_RETRY_MS = 2000

/** One server-sent stream, to its end: each `data:` line goes to `onData`. */
async function readEvents(fetchImpl, url, headers, signal, onData) {
  const res = await fetchImpl(url, { headers, signal })
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    buf += dec.decode(value, { stream: true })
    for (let i = buf.indexOf('\n\n'); i >= 0; i = buf.indexOf('\n\n')) {
      const line = buf
        .slice(0, i)
        .split('\n')
        .find((l) => l.startsWith('data: '))
      buf = buf.slice(i + 2)
      if (line) onData(line.slice(6))
    }
  }
}

/** The daemon this browser is paired with, as { base, token }, or null. */
function pairedWith(store) {
  try {
    const c = JSON.parse(store.get('daemon') || 'null')
    return (c?.port || c?.url) && c?.token ? { base: baseOf(c), token: c.token } : null
  } catch {
    return null
  }
}

/**
 * @param {{ store: { get: (k: string) => string, set: (k: string, v: string) => void }, fetchImpl?: (url: any, init?: any) => Promise<Response>, signal?: AbortSignal }} o
 * `store` holds the pairing (the page's secrets). Resolves to a hub-shaped object, or null when no daemon hub answers.
 */
export async function connectDaemonHub({ store, fetchImpl = (u, i) => fetch(u, i), signal }) {
  const at = pairedWith(store)
  if (!at) return null
  const auth = { authorization: `Bearer ${at.token}` }
  try {
    const r = await fetchImpl(`${at.base}/api/daemon/hubhost`, { headers: auth, signal: AbortSignal.timeout(2500) })
    if (!r.ok || !(await r.json())?.hub?.running) return null
  } catch {
    return null
  }
  const link = createDaemonLink({ store, fetchImpl }) // pairing and its status are the page's own business with the daemon, not the hub's
  const sockets = new Set()

  /** The routes that are the page's own business with the daemon (pairing and how it stands), or null. */
  async function ownRoute(method, path, body) {
    if (path === '/api/daemon' && method === 'GET') {
      const st = await link.status()
      return { status: 200, json: { ok: true, installed: st.running || st.paired, ...st, sync: syncNote } }
    }
    if (path === '/api/daemon/pair' && method === 'POST') {
      const b = JSON.parse(body || '{}')
      const r = await link.pair(b.code, b.port, b.url ? { url: b.url, password: b.password } : undefined)
      return { status: r.ok ? 200 : 400, json: r }
    }
    if (path === '/api/daemon/unlink' && method === 'POST') {
      link.unlink()
      return { status: 200, json: { ok: true } }
    }
    return null
  }

  async function handle(method, path, search = '', body = '') {
    const own = await ownRoute(method, path, body)
    if (own) return own
    try {
      const r = await fetchImpl(`${at.base}/api/daemon/hubhost/call`, {
        method: 'POST',
        headers: { ...auth, 'content-type': 'application/json' },
        body: JSON.stringify({ method, path, search, body }),
      })
      const j = await r.json()
      if (r.status === 401 || r.status === 403) link.unlink() // the daemon no longer accepts this browser: pair again
      if (!j?.ok)
        return { status: r.status || 502, json: { ok: false, error: j?.error || 'the daemon did not answer' } }
      return {
        status: j.status,
        ...(j.dataUrl ? { dataUrl: j.dataUrl } : j.text != null ? { text: j.text } : { json: j.json }),
      }
    } catch {
      return {
        status: 502,
        json: { ok: false, error: 'the daemon is not answering (is it running? zod-daemon start)' },
      }
    }
  }
  const syncNote = { online: true, migrated: true, pending: 0, unsupported: false, files: 0, hub: 'daemon' }

  // the hub's events, as they happen; a dropped stream is opened again
  void (async () => {
    while (!signal?.aborted) {
      try {
        await readEvents(fetchImpl, `${at.base}/api/daemon/hubhost/events`, auth, signal, (data) => {
          for (const s of sockets) s.deliver(data)
        })
      } catch {
        if (signal?.aborted) return
      }
      await new Promise((r) => setTimeout(r, EVENT_RETRY_MS))
    }
  })()

  return {
    handle,
    sockets,
    link,
    emit: (e) => {
      for (const s of sockets) s.deliver(JSON.stringify({ type: 'chat', runId: '', event: e }))
    },
    visible: () => {},
    daemonEvent: () => {},
    stop: () => {},
  }
}
