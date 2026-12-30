// The page side of the hub: plain fetch('/api/...') and the chat WebSocket are answered by the hub the paired daemon runs (daemon-hub.js). The page has no hub of its own: with no
// daemon it has the lobby (setup only) and the splash walks the person through installing and pairing it.

import { createDaemonLink } from './daemon.js'
import { createDaemonBacked } from './daemon-backed.js'
import { connectDaemonHub, lobbyHub } from './daemon-hub.js'
import { idbAdapter, memoryAdapter } from './store.js'

/** The paths the page sends to its hub (the same pattern runtime/hub.js uses). */
const HUB_PATH = /^\/(api|flow|plugins|sdk|zwall|zwall-asset|zod-|mcp\b)/

class HubSocket {
  onopen = null
  onmessage = null
  onclose = null
  constructor(url, hub) {
    this.url = String(url)
    this.readyState = 0
    this.hub = hub
    hub.sockets.add(this)
    setTimeout(() => {
      if (this.readyState !== 0) return
      this.readyState = 1
      this.onopen?.({ type: 'open' })
    }, 0)
  }
  deliver(data) {
    if (this.readyState === 1) this.onmessage?.({ data })
  }
  send() {}
  close() {
    if (this.readyState === 3) return
    this.readyState = 3
    this.hub.sockets.delete(this)
    this.onclose?.({ code: 1000, type: 'close' })
  }
  addEventListener(t, fn) {
    this[`on${t}`] = fn
  }
  removeEventListener() {}
}

/** What only a page can do for the hub: reload for an update, and a desktop notification when the page is behind another and the person allowed it. */
const reload = async (win) => {
  try {
    for (const k of await win.caches.keys()) await win.caches.delete(k)
    const reg = await win.navigator.serviceWorker?.getRegistration()
    await reg?.update()
  } catch {}
  win.location.reload()
}
const readSecrets = (win) => {
  try {
    return JSON.parse(win.localStorage.getItem('zod-browser:secrets') || '{}') || {}
  } catch {
    return {}
  }
}
const keepSecret = (win, k, v) => {
  try {
    const all = { ...readSecrets(win), [k]: v }
    win.localStorage.setItem('zod-browser:secrets', JSON.stringify(all))
  } catch {}
}

const storeOf = (win) => ({ get: (k) => readSecrets(win)[k] || '', set: (k, val) => keepSecret(win, k, val) })

/** The hub the paired daemon runs (daemon-hub.js), or null: no daemon, or no hub there yet. */
async function daemonHub(win, real, stop, page) {
  const hub = await connectDaemonHub({ store: storeOf(win), fetchImpl: real, signal: stop.signal, page })
  if (hub) await moveLegacy(win, hub)
  return hub
}

/**
 * What this browser still holds from the days it kept the data itself (the model keys in its storage, the chats, settings and memory in IndexedDB) goes up to the daemon once, is
 * checked there, and is then removed from the browser (daemon-backed.js does the move and the checking; a file that does not verify stops it and nothing is deleted).
 */
async function moveLegacy(win, hub) {
  const secrets = readSecrets(win)
  let legacy
  try {
    legacy = win.indexedDB ? idbAdapter() : memoryAdapter()
  } catch {
    legacy = memoryAdapter()
  }
  const holds = (await legacy.keys().catch(() => [])).length > 0 || !!(secrets.llmApiKey || secrets.decisionApiKey)
  if (!holds) return
  const backed = createDaemonBacked({
    legacy,
    initial: secrets,
    persistSecret: (k, val) => keepSecret(win, k, val),
    getApi: () => (method, path, body) => hub.link.api(method, path, body, true),
  })
  await backed.start()
  await backed.sync()
  win.__zodLegacyMove = backed.status()
}

/** After pairing in this page's life: when the daemon's hub is up, reload so the page uses it (its files and keys are the daemon's, not this page's). */
async function switchToDaemonHub(win, real, stop) {
  await new Promise((r) => setTimeout(r, 600)) // the worker hands the new token to the page's storage a moment after pairing
  const probe = new AbortController()
  const hub = await daemonHub(win, real, probe, undefined)
  probe.abort()
  if (hub && !stop.signal.aborted) win.location.reload()
}

/** Paired, but the daemon's hub is not up yet (it is fetching its runtime): look again until it is, then reload onto it. */
function waitForDaemonHub(win, real, stop) {
  const timer = win.setInterval(async () => {
    const probe = new AbortController()
    const hub = await connectDaemonHub({ store: storeOf(win), fetchImpl: real, signal: probe.signal })
    probe.abort()
    if (hub) win.location.reload()
  }, 4000)
  stop.signal.addEventListener('abort', () => win.clearInterval(timer))
}

async function installBrowserHub(win = window) {
  if (win.__zodBrowserHub) return win.__zodBrowserHub
  const real = win.fetch.bind(win)
  const versionUrl = new URL('version.json', win.document.baseURI).href
  let v = {}
  try {
    v = await (await real(`${versionUrl}?t=${Date.now()}`, { cache: 'no-store' })).json()
  } catch {}
  const stop = new AbortController()
  const page = {
    version: v.version || '0.0.0',
    // the build this page's own code was made in (baked in at build time); version.json says which is live, so a stale page is told it is stale
    build: import.meta.env?.BUILD_ID || v.build || '',
    versionUrl,
    base: win.document.baseURI,
    reload: () => void reload(win),
  }
  await pairFromAddress(win, createDaemonLink({ store: storeOf(win), fetchImpl: real })) // the installer opens the page with a one-time code in its address
  const viaDaemon = await daemonHub(win, real, stop, page)
  const hub = viaDaemon || lobbyHub({ store: storeOf(win), fetchImpl: real, page })
  if (!viaDaemon) waitForDaemonHub(win, real, stop)
  // a tab nobody is looking at, with no chat answering, updates itself quietly
  const look = async () => {
    await hub.updater.check()
    if (hub.updater.status().state === 'available' && win.document.hidden) void hub.updater.apply()
  }
  const timer = win.setInterval(look, 10 * 60 * 1000)
  stop.signal.addEventListener('abort', () => win.clearInterval(timer))

  const w = /** @type {any} */ (win)
  w.fetch = async (input, init = {}) => {
    const url = new URL(
      typeof input === 'string' || input instanceof URL ? String(input) : input.url,
      win.location.href,
    )
    if (url.origin === win.location.origin && HUB_PATH.test(url.pathname)) {
      const method = init.method || (typeof input === 'object' && input.method) || 'GET'
      const pairing = !viaDaemon && method === 'POST' && url.pathname === '/api/daemon/pair'
      let body = init.body
      if (body === undefined && typeof input === 'object' && input.text) body = await input.clone().text()
      const r = /** @type {any} */ (
        await hub.handle(method, url.pathname, url.search, typeof body === 'string' ? body : body ? String(body) : '')
      )
      if (pairing && r.status === 200) void switchToDaemonHub(win, real, stop) // paired just now: if the daemon runs the hub, the page takes it
      if (r.dataUrl) {
        const [head, b64] = r.dataUrl.split(',')
        const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
        return new Response(bin, { status: 200, headers: { 'content-type': head.slice(5, head.indexOf(';')) } })
      }
      if (r.text !== undefined)
        return new Response(r.text, { status: r.status, headers: { 'content-type': 'text/plain; charset=utf-8' } })
      return new Response(JSON.stringify(r.json), { status: r.status, headers: { 'content-type': 'application/json' } })
    }
    return real(input, init)
  }
  const Native = win.WebSocket
  w.WebSocket = function WebSocket(url, protocols) {
    if (/\/zod-(chat|reload)(\?|$)/.test(String(url))) return new HubSocket(url, hub)
    return new Native(url, protocols)
  }
  Object.assign(w.WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 })
  w.WebSocket.prototype = Native.prototype
  hub.stop = () => stop.abort()
  win.__zodBrowserHub = hub
  win.__zodBrowserMode = true
  win.document.documentElement.dataset.browserHub = viaDaemon ? 'daemon' : 'lobby'
  return hub
}

/** `zod-daemon open` opens this page with a one-time code in the address (after the #, which no server ever sees): pair with it and clear the address. */
async function pairFromAddress(win, link) {
  const hash = new URLSearchParams(win.location.hash.replace(/^#/, ''))
  if (!hash.get('code')) return
  const r = await link.pair(hash.get('code'), hash.get('daemon'))
  win.__zodDaemonPaired = r.ok
  win.history.replaceState(null, '', win.location.pathname + win.location.search)
}

/** Use the browser hub when there is no server to talk to: on GitHub Pages or with ?hub=browser always, never with ?hub=server. */
export async function maybeInstallBrowserHub(win = window) {
  if (typeof win === 'undefined' || !win.location?.protocol.startsWith('http')) return null
  const search = win.location.search
  if (/[?&]hub=server\b/.test(search)) return null
  const forced = /[?&]hub=browser\b/.test(search) || /\.github\.io$/.test(win.location.hostname)
  if (!forced) {
    try {
      const r = await win.fetch('/api/bootstrap', { signal: AbortSignal.timeout(2500) })
      if ((await r.json())?.ok) return null // a Zod server answered: the page works as it always did
    } catch {
      /* no server: the browser hub */
    }
  }
  return installBrowserHub(win)
}
