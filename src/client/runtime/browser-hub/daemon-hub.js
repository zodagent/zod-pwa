// The page's end of the hub when the daemon runs it (zod-daemon hubhost.go): the same few things the page needs from a hub (handle a request, the chat events, pair the daemon), over
// the daemon's own routes, with this browser's pairing token. Nothing is kept here: the files, the settings and the model keys are the daemon's. The page has no hub of its own: with
// no daemon (or one whose hub is not up yet) it has the lobby, which answers only the daemon's setup (status, pairing) and says "install the daemon" to anything else.
import { baseOf, createDaemonLink } from './daemon.js'
import { createUpdater } from './updates.js'

const EVENT_RETRY_MS = 2000
const CHANGE_MS = 350 // a burst of changes is one refresh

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

const WHY = {
  old: 'Your Zod daemon is older than this page: it does not run the agent yet. Update it with: zod-daemon update (then restart it).',
  starting:
    'The Zod daemon is starting the agent (it may be fetching its runtime). This page opens by itself when it is ready.',
}
// what the page may ask of the daemon besides pairing: calls with no body, and calls whose body is picked field by field
const DAEMON_PLAIN = new Set(['pause', 'resume', 'restart', 'quit', 'extension/install', 'sessions/clear'])
const MODEL_KEYS = new Set(['llmApiKey', 'decisionApiKey'])
const DAEMON_WITH_BODY = {
  // the setup screen takes the model key: only these two names
  'hub/secret': (b) => (MODEL_KEYS.has(b?.name) ? { name: b.name, value: String(b?.value || '') } : null),
  'sessions/remove': (b) => ({ id: String(b?.id || '') }),
  password: (b) => ({ password: String(b?.password || ''), current: String(b?.current || '') }),
}
const NEEDS_DAEMON = {
  ok: false,
  needsDaemon: true,
  error:
    'This needs the Zod daemon on your computer. Install it from https://www.zodagent.com/resources/download: the app is its front end, and it keeps your chats, settings and keys.',
}

/**
 * The page's own business with the daemon and with itself, the same whether or not the daemon's hub is up: how the daemon stands, pairing, and the update of this page.
 * `page` = { version, build, versionUrl, reload } (what only the page knows).
 */
function ownRoutes({ link, fetchImpl, page, syncNote, hubState, modelsInfo = async () => null }) {
  const updater = createUpdater({
    fetchImpl,
    running: { version: page?.version || '0.0.0', build: page?.build || '' },
    versionUrl: page?.versionUrl || 'version.json',
    apply: async () => page?.reload?.(),
  })
  const statusRoute = async () => {
    const st = await link.status()
    const hub = st.paired ? await hubState() : ''
    const models = hub === 'running' ? await modelsInfo() : null // is a chat model linked, and a decision model: what the setup screen asks
    return {
      status: 200,
      json: {
        ok: true,
        installed: st.running || st.paired,
        ...st,
        ...(hub ? { hub } : {}),
        ...(models ? { models } : {}),
        sync: syncNote(),
      },
    }
  }
  /** What the page asks of the daemon itself with its own token (password, pause, extension, sessions, the activity feed): passed on as it is, field by field, nothing else. */
  const passOn = async (method, path, search, body) => {
    const sub = path.replace(/^\/api\/daemon\//, '')
    if (!/^[a-z][a-z0-9/_-]*$/i.test(sub) || (/^hub(host)?(\/|$)/.test(sub) && sub !== 'hub/secret')) return null // the hub's own routes are not this
    let send
    if (method === 'GET') send = undefined
    else if (method !== 'POST') return null
    else if (DAEMON_PLAIN.has(sub)) send = undefined
    else if (sub in DAEMON_WITH_BODY) send = DAEMON_WITH_BODY[sub](JSON.parse(body || '{}'))
    else return null
    if (send === null) return { status: 400, json: { ok: false, error: 'not allowed' } }
    try {
      const r = await link.api(method, `/api/daemon/${sub}${method === 'GET' ? search || '' : ''}`, send, true)
      return { status: r.status, json: r.json ?? { ok: false, error: 'no answer' } }
    } catch (e) {
      return { status: 409, json: { ok: false, error: e.message } }
    }
  }
  const route = async (method, path, body, search = '') => {
    if (path === '/api/daemon' && method === 'GET') return statusRoute()
    if (path === '/api/daemon/pair' && method === 'POST') {
      const b = JSON.parse(body || '{}')
      const r = await link.pair(b.code, b.port, b.url ? { url: b.url, password: b.password } : undefined)
      return { status: r.ok ? 200 : 400, json: r }
    }
    if (path === '/api/daemon/unlink' && method === 'POST') {
      link.unlink()
      return { status: 200, json: { ok: true } }
    }
    if (path.startsWith('/api/daemon/')) return passOn(method, path, search, body)
    return path.startsWith('/api/updater/') ? updaterRoute(path.slice(13)) : null
  }
  const updaterRoute = async (op) => {
    if (op === 'status') return { status: 200, json: updater.status() }
    if (op === 'check') return { status: 200, json: { ok: true, ...(await updater.check()) } }
    return op === 'apply' ? { status: 200, json: await updater.apply() } : null
  }
  return { route, updater }
}

/** How the paired daemon's hub stands: 'running', 'starting' (the daemon is fetching or starting its runtime), 'old' (a daemon from before it ran the hub) or 'down' (not answering); '' when not paired. */
export async function probeHub(at, fetchImpl) {
  if (!at) return ''
  const fresh = seen.get(at.base)
  if (fresh && Date.now() - fresh.at < PROBE_MS) return fresh.state
  const state = await probeNow(at, fetchImpl)
  seen.set(at.base, { at: Date.now(), state })
  return state
}

const seen = new Map() // daemon address -> { at, state }: the answer is asked for by several callers at once, and a page that polls must not hammer a daemon
const PROBE_MS = 2500
export const forgetProbes = () => seen.clear() // (tests, and a page that was just paired)
const HUB_API = 4 // the control API level that has the hub (the daemon's hello says it, and the hello is open to pages: an older daemon is known without asking it for a route it lacks)

async function probeNow(at, fetchImpl) {
  try {
    const hello = await fetchImpl(`${at.base}/api/browser/hello`, { signal: AbortSignal.timeout(2500) })
    if (Number((await hello.json())?.apiLevel || 0) < HUB_API) return 'old'
  } catch {
    return 'down'
  }
  try {
    const r = await fetchImpl(`${at.base}/api/daemon/hubhost`, {
      headers: { authorization: `Bearer ${at.token}` },
      signal: AbortSignal.timeout(2500),
    })
    if (r.status === 404) return 'old'
    return r.ok && (await r.json())?.hub?.running ? 'running' : 'starting'
  } catch {
    return 'down'
  }
}

/** What the page has when no daemon hub answers: setup only. Everything else says the daemon is needed. */
export function lobbyHub({ store, fetchImpl = (u, i) => fetch(u, i), page }) {
  const link = createDaemonLink({ store, fetchImpl })
  const own = ownRoutes({
    link,
    fetchImpl,
    page,
    syncNote: () => null,
    hubState: () => probeHub(pairedWith(store), fetchImpl),
  })
  return {
    sockets: new Set(),
    link,
    updater: own.updater,
    handle: async (method, path, search = '', body = '') => {
      const mine = await own.route(method, path, body, search)
      if (mine) return mine
      const state = await probeHub(pairedWith(store), fetchImpl)
      return { status: 503, json: { ...NEEDS_DAEMON, ...(WHY[state] ? { error: WHY[state] } : {}), hub: state } }
    },
    emit: () => {},
    visible: () => {},
    daemonEvent: () => {},
    stop: () => {},
  }
}

/**
 * @param {{ store: { get: (k: string) => string, set: (k: string, v: string) => void }, fetchImpl?: (url: any, init?: any) => Promise<Response>, signal?: AbortSignal, page?: { version?: string, build?: string, versionUrl?: string, base?: string, reload?: () => void } }} o
 * `store` holds the pairing (the page's secrets). Resolves to a hub-shaped object, or null when no daemon hub answers.
 */
export async function connectDaemonHub({ store, fetchImpl = (u, i) => fetch(u, i), signal, page }) {
  const at = pairedWith(store)
  if (!at) return null
  const auth = { authorization: `Bearer ${at.token}` }
  if ((await probeHub(at, fetchImpl)) !== 'running') return null
  const link = createDaemonLink({ store, fetchImpl }) // pairing and its status are the page's own business with the daemon, not the hub's
  const sockets = new Set()
  const syncNote = () => ({ online: true, migrated: true, pending: 0, unsupported: false, files: 0, hub: 'daemon' })
  const own = ownRoutes({
    link,
    fetchImpl,
    page,
    syncNote,
    hubState: async () => 'running',
    modelsInfo: async () => {
      const j = /** @type {any} */ (await handle('GET', '/api/unified')).json
      return j?.model ? { chat: j.model, decision: j.decision, look: j.look } : null
    },
  })

  async function handle(method, path, search = '', body = '') {
    const mine = await own.route(method, path, body, search)
    if (mine) return mine
    try {
      const r = await fetchImpl(`${at.base}/api/daemon/hubhost/call`, {
        method: 'POST',
        headers: { ...auth, 'content-type': 'application/json' },
        body: JSON.stringify({ method, path, search, body, ...(page?.base ? { site: page.base } : {}) }),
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
  const emit = (e) => {
    for (const s of sockets) s.deliver(JSON.stringify({ type: 'chat', runId: '', event: e }))
  }

  // The window follows the daemon: what changes there (a file written by an MCP client's run, another window, an editor; a session that appears; the stream coming back after a
  // cut) is told to the window as the same events the hub's own writes make, a moment later and once for a burst, and the window reads again what changed.
  const changed = new Set()
  let everything = false
  let chats = false
  let timer = 0
  const flush = () => {
    timer = 0
    const files = everything ? true : [...changed]
    const again = chats || everything
    changed.clear()
    everything = chats = false
    emit({ kind: 'state_patch', patch: { files } })
    if (again) emit({ kind: 'ui_command', action: 'refresh_chats' })
  }
  const soon = () => {
    if (!timer) timer = Number(setTimeout(flush, CHANGE_MS))
  }
  const daemonEvent = (name, data) => {
    if (name === 'open')
      everything = true // the stream began or came back: whatever was missed
    else if (name === 'store' && data?.path) {
      changed.add(String(data.path))
      if (String(data.path).startsWith('chats/')) chats = true
    } else if (name === 'status' || name === 'activity')
      chats = true // a client's session appeared, or one of its calls finished: its chat changed
    else return
    soon()
  }

  // the hub's events, as they happen; a dropped stream is opened again
  let opened = false
  void (async () => {
    while (!signal?.aborted) {
      try {
        if (opened) daemonEvent('open') // the hub's stream came back: what it said meanwhile is read again
        opened = true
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
    updater: own.updater,
    emit,
    visible: () => {},
    daemonEvent,
    stop: () => clearTimeout(timer),
  }
}
