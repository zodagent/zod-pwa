// The page side of the browser hub: plain fetch('/api/...') and the chat WebSocket are answered from the hub. The hub runs in a worker (worker.js: a hidden tab
// does not slow it) and, where a worker cannot start, in the page itself.

import { createDaemonBacked } from './daemon-backed.js'
import { connectDaemonHub } from './daemon-hub.js'
import { createBrowserHub } from './index.js'
import { connectWorker } from './remote.js'
import { createFileStore, idbAdapter, memoryAdapter } from './store.js'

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
function notify(win, title, body) {
  try {
    if (typeof win.Notification === 'undefined' || win.Notification.permission !== 'granted') return
    if (win.document.visibilityState === 'visible') return
    new win.Notification(title, { body: String(body).slice(0, 240), icon: './icon-192.png', tag: 'zod' })
  } catch {}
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

/** The hub the paired daemon runs (daemon-hub.js), or null: no daemon, no hub there yet, or a page that is asked not to (?hub=page). */
async function daemonHub(win, real, stop) {
  if (/[?&]hub=(page|worker)\b/.test(win.location.search) || win.localStorage.getItem('zod:daemonhub') === 'off')
    return null
  const store = { get: (k) => readSecrets(win)[k] || '', set: (k, val) => keepSecret(win, k, val) }
  const hub = await connectDaemonHub({ store, fetchImpl: real, signal: stop.signal })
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
  const hub = await daemonHub(win, real, probe)
  probe.abort()
  if (hub && !stop.signal.aborted) win.location.reload()
}

/** The hub in a worker, or null (a page that is asked not to use one, or where it cannot start). */
async function workerHub(win, v, versionUrl) {
  const off = /[?&]hub=page\b/.test(win.location.search) || win.localStorage.getItem('zod:worker') === 'off'
  if (!v.worker || typeof win.Worker === 'undefined' || off) return null
  try {
    return await connectWorker({
      url: new URL(v.worker, win.document.baseURI).href,
      init: {
        secrets: readSecrets(win),
        version: v.version || '0.0.0',
        build: v.build || '',
        versionUrl,
        libraryUrl: new URL('wallpapers/library.json', win.document.baseURI).href,
        origin: win.location.origin,
      },
      onSecret: (k, val) => keepSecret(win, k, val),
      onApplyUpdate: () => void reload(win),
      onNotify: (title, body) => notify(win, title, body),
    })
  } catch {
    return null // the hub runs in the page, as it always could
  }
}

/** The hub in the page: the same hub, with the update check and the routine runs the worker does for itself. */
async function pageHub(win, real, v, versionUrl, stop) {
  let hubRef = null
  const legacy = (() => {
    try {
      return win.indexedDB ? idbAdapter() : memoryAdapter()
    } catch {
      return memoryAdapter()
    }
  })()
  // the daemon holds the files and the model keys; the browser's own store is only emptied into it (daemon-backed.js)
  const backed = createDaemonBacked({
    legacy,
    initial: readSecrets(win),
    persistSecret: (k, val) => keepSecret(win, k, val),
    getApi: () => (hubRef?.link.paired() ? (method, path, body) => hubRef.link.api(method, path, body, true) : null),
    emit: (e) => hubRef?.emit('', e),
  })
  const hub = createBrowserHub({
    files: createFileStore(backed.adapter),
    secrets: backed.secrets,
    syncStatus: backed.status,
    fetchImpl: real,
    libraryUrl: new URL('wallpapers/library.json', win.document.baseURI).href,
    version: v.version || '0.0.0',
    build: v.build || '',
    versionUrl,
    origin: win.location.origin,
    applyUpdate: () => reload(win),
    raise: (title, body) => notify(win, title, body),
  })
  hubRef = hub
  await backed.start()
  hub.daemonEvent = (name, data) => void backed.onEvent(name, data)
  await hub.refresh()
  const look = async () => {
    await hub.updater.check()
    if (hub.updater.available() && win.document.hidden && !hub.runner.running().length) void hub.updater.apply()
  }
  const timer = win.setInterval(look, 10 * 60 * 1000)
  stop.signal.addEventListener('abort', () => win.clearInterval(timer))
  void hub.routines.pullRuns()
  win.document.addEventListener(
    'visibilitychange',
    () => {
      if (win.document.hidden) return
      void hub.updater.check()
      void hub.routines.pullRuns()
    },
    { signal: stop.signal },
  )
  return hub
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
  const viaDaemon = await daemonHub(win, real, stop)
  const remote = viaDaemon || (await workerHub(win, v, versionUrl))
  const hub = remote || (await pageHub(win, real, v, versionUrl, stop))
  if (remote && !viaDaemon) {
    const tell = () => remote.visible(!win.document.hidden)
    win.document.addEventListener('visibilitychange', tell, { signal: stop.signal })
    tell()
  }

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
      const r = await hub.handle(
        method,
        url.pathname,
        url.search,
        typeof body === 'string' ? body : body ? String(body) : '',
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
  hub.stop = () => {
    stop.abort()
    hub.worker?.terminate()
  }
  await pairFromAddress(win, hub)
  win.__zodBrowserHub = hub
  win.__zodBrowserMode = true
  win.__zodHubWorker = !!remote && !viaDaemon
  win.document.documentElement.dataset.browserHub = viaDaemon ? 'daemon' : remote ? 'worker' : '1'
  return hub
}

/** `zod-daemon open` opens this page with a one-time code in the address (after the #, which no server ever sees): pair with it and clear the address. */
async function pairFromAddress(win, hub) {
  const hash = new URLSearchParams(win.location.hash.replace(/^#/, ''))
  if (!hash.get('code')) return
  const r = await hub.link.pair(hash.get('code'), hash.get('daemon'))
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
