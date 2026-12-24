// The browser hub: Zod with no server. The page asks '/api/...' and listens on the chat socket exactly as it does with a server; this answers
// from the browser itself. Chats and settings are files kept in IndexedDB, a chat run goes straight to the person's own model provider, and what
// needs a computer (files, shell, the browser, routines, connectors) is not here: that is the daemon's job, and the page says so.
import { createBackup } from './backup.js'
import { createBenchmark } from './benchmark.js'
import { createChatRunner } from './chat.js'
import { createChats } from './chats.js'
import { windowFor } from './compress.js'
import { createConnectors } from './connectors.js'
import { createDaemonLink } from './daemon.js'
import { createFolders } from './folders.js'
import { createI18n } from './i18n.js'
import { createLibrary as createSkills } from './library.js'
import { createMake } from './make.js'
import { createNotifications } from './notifications.js'
import { createCompleter, createModelLister, decisionOf, providerOf } from './provider.js'
import { createRoutines } from './routines.js'
import { createSelf } from './self.js'
import { createStatus } from './status.js'
import { createFileStore, idbAdapter, memoryAdapter } from './store.js'
import { createUpdater } from './updates.js'
import { createLibrary, createWallpaperRoutes } from './wallpapers.js'

/** The paths the page sends to its hub (the same pattern runtime/hub.js uses). */
const HUB_PATH = /^\/(api|flow|plugins|sdk|zwall|zwall-asset|zod-|mcp\b)/

const json = (body, status = 200) => ({ status, json: body })
const NOT_HERE = {
  ok: false,
  error:
    'This needs the Zod daemon on your computer. Install it from https://www.zodagent.com/resources/download, then pair it in Settings.',
}
const SECRET_KEYS = ['llmApiKey', 'decisionApiKey']

export function createBrowserHub({
  files = createFileStore(memoryAdapter()),
  secrets = /** @type {any} */ ({}),
  fetchImpl = (url, init = undefined) => fetch(url, init),
  version = '0.0.0',
  build = '',
  origin = '',
  applyUpdate = async () => {},
  versionUrl = 'version.json',
  libraryUrl = 'wallpapers/library.json',
  retryMs = 1200,
} = {}) {
  const sockets = new Set()
  const logs = [] // what the page reported about itself (runtime/remote-logger): the last 200, for finding problems
  let shippedList = null
  const library = createLibrary({
    files,
    fetchImpl,
    shipped: async () => {
      if (shippedList) return shippedList
      try {
        const r = await fetchImpl(libraryUrl)
        shippedList = r.ok ? (await r.json()).items || [] : []
      } catch {
        shippedList = []
      }
      return shippedList
    },
  })
  const wallpaper = createWallpaperRoutes({ files, loadList: () => library.list() })
  const updater = createUpdater({ fetchImpl, running: { version, build }, versionUrl, apply: applyUpdate })
  const emit = (runId, event) => {
    const data = JSON.stringify({ type: 'chat', runId, event })
    for (const s of sockets) s.deliver(data)
  }
  const secretStore = {
    get: (k) => secrets.get?.(k) ?? secrets[k] ?? '',
    set: (k, v) => {
      if (secrets.set) secrets.set(k, v)
      else secrets[k] = v
    },
  }
  const readSettings = async () => {
    try {
      return JSON.parse((await files.read('workspace/settings.json')) || '{}') || {}
    } catch {
      return {}
    }
  }
  let settingsCache = {}
  const refresh = async () => (settingsCache = await readSettings())
  const link = createDaemonLink({ store: secretStore, fetchImpl })
  const routines = createRoutines({ files, link })
  /** The chat changes a setting (zod_set): kept in the settings file, and the open page is told so it takes it in. */
  const setSettings = async (patch) => {
    const next = { ...(await readSettings()), ...patch }
    await files.write('workspace/settings.json', JSON.stringify(next, null, 2))
    await refresh()
    emit('', { kind: 'state_patch', patch: { settings: next } })
  }
  const backup = createBackup({
    files,
    link,
    getSettings: () => settingsCache,
    onRestored: async () => {
      await refresh()
      emit('', { kind: 'state_patch', patch: { settings: settingsCache } })
    },
  })
  const notes = createNotifications({ files, emit, getSettings: () => settingsCache })
  const skills = createSkills({ files, link, getSettings: () => settingsCache })
  const connectors = createConnectors({ link })
  const status = createStatus({
    link,
    routines,
    connectors,
    agents: () => runner.agents(),
    updater,
    files,
    getSettings: () => settingsCache,
    getKey: (k) => secretStore.get(k),
    version,
    ui: () => windowState,
  })
  const runner = createChatRunner({
    files,
    getSettings: () => settingsCache,
    getKey: (k) => secretStore.get(k),
    emit,
    notes,
    fetchImpl,
    retryMs: Math.min(retryMs, 1500),
    agent: { link, routineTool: routines.tool, status, self: () => self },
  })

  const folders = createFolders({ link })
  const benchmark = createBenchmark({
    decision: () => decisionOf(settingsCache, (k) => secretStore.get(k)),
    fetchImpl,
  })
  const complete = createCompleter({ fetchImpl, getSettings: () => settingsCache, getKey: (k) => secretStore.get(k) })
  const i18n = createI18n({ files, complete })
  const chats = createChats({ files, emit, complete })
  const providerModels = createModelLister({
    fetchImpl,
    getSettings: () => settingsCache,
    getKey: (k) => secretStore.get(k),
  })
  const self = createSelf({
    getSettings: () => settingsCache,
    setSettings,
    chats,
    library: skills,
    runner: () => runner,
    emit,
    providerModels,
    wallpapers: () => library.list(),
  })
  let windowState = {} // where the window says it is (the page open, the chat shown)
  const make = createMake({
    retryMs,
    complete,
    fetchImpl,
    settings: () => settingsCache,
    provider: () => providerOf(settingsCache, secretStore.get('llmApiKey')),
    decision: () => decisionOf(settingsCache, (k) => secretStore.get(k)),
  })
  const linked = () => {
    const p = providerOf(settingsCache, secretStore.get('llmApiKey'))
    return { ready: p.ready, name: settingsCache.llmModel || 'openrouter/free', hasKey: !!p.key }
  }

  /** GET /api/models: the models of the linked provider; ?for=decision lists the decision model's own address, those that answer with decisions first. */
  async function models(search = '') {
    await refresh()
    const forWhat = new URLSearchParams(search).get('for')
    if (forWhat === 'benchmark') return json(await benchmark())
    const forDecision = forWhat === 'decision'
    const cfg =
      (forDecision && decisionOf(settingsCache, (k) => secretStore.get(k))) ||
      providerOf(settingsCache, secretStore.get('llmApiKey'))
    try {
      const r = await fetchImpl(`${cfg.base}/models`, {
        headers: cfg.key ? { authorization: `Bearer ${cfg.key}` } : {},
      })
      if (!r.ok) return json({ ok: false, error: `the provider answered ${r.status}`, models: [] })
      const j = await r.json()
      const all = (j.data || j.models || []).map((m) => (typeof m === 'string' ? m : m.id || m.name)).filter(Boolean)
      if (!forDecision) return json({ ok: true, models: all })
      const own = [...(await make.decisionIds(cfg.base))]
      return json({ ok: true, models: [...own, ...all.filter((id) => !own.includes(id))], decisions: own.length })
    } catch {
      return json({ ok: false, error: 'the provider could not be reached from this browser', models: [] })
    }
  }

  /** The terminal screen: the daemon's background commands, and stopping one. */
  async function terminalRoute(path, body) {
    if (!link.paired()) return json({ ok: true, enabled: false, processes: [], needs: 'pair' })
    try {
      if (path === '/api/terminal/stop') {
        const r = await link.call('shell_stop', { id: String(body.id || '') })
        return json({ ok: r.ok, ...(r.ok ? {} : { error: r.text }) })
      }
      const r = await link.call('shell_list')
      const list = JSON.parse(r.text || '{}').commands || []
      return json({
        ok: true,
        enabled: r.ok,
        processes: list.map((c) => ({ id: c.id, command: c.command, pid: c.pid, running: c.running })),
      })
    } catch (e) {
      return path === '/api/terminal/stop'
        ? json({ ok: false, error: e.message })
        : json({ ok: true, enabled: false, processes: [], error: e.message })
    }
  }

  const daemonStatus = async () => {
    const st = await link.status()
    return json({ ok: true, installed: st.running || st.paired, ...st })
  }
  const daemonPair = async (body) => {
    const r = await link.pair(body.code, body.port)
    if (r.ok) void routines.pullRuns()
    return json(r, r.ok ? 200 : 400)
  }
  const daemonUnlink = () => {
    link.unlink()
    return json({ ok: true })
  }
  const daemonStart = () =>
    json(
      {
        ok: false,
        error:
          'a web page cannot start a program: run  zod-daemon start  in a terminal (or open Zod from the daemon: zod-daemon open)',
      },
      409,
    )
  const daemonControl = async (sub) => {
    try {
      return json(await link.api('POST', `/api/daemon/${sub}`))
    } catch (e) {
      return json({ ok: false, error: e.message }, 409)
    }
  }

  /** The daemon's side of the app: status, pairing, pause and the like. */
  async function daemonRoute(method, sub, body) {
    if (method === 'GET' && sub === '') return daemonStatus()
    if (method !== 'POST') return null
    if (sub === 'pair') return daemonPair(body)
    if (sub === 'unlink') return daemonUnlink()
    if (sub === 'start') return daemonStart()
    return ['pause', 'resume', 'restart', 'quit'].includes(sub) ? daemonControl(sub) : null
  }

  /** One request: returns { status, json } or { status, text }. */
  async function handle(method, pathname, search = '', bodyText = '') {
    method = method.toUpperCase()
    const path = pathname.replace(/\/+$/, '') || '/'
    let body = {}
    if (bodyText && !pathname.startsWith('/api/files/')) {
      try {
        body = JSON.parse(bodyText)
      } catch {
        body = {}
      }
    }

    // the one files API
    if (pathname.startsWith('/api/files/') || path === '/api/files') {
      const rel = pathname.slice('/api/files'.length).split('/').filter(Boolean).map(decodeURIComponent).join('/')
      if (method === 'GET' && pathname.endsWith('/')) return json({ ok: true, entries: await files.list(rel) })
      if (method === 'GET') {
        const t = await files.read(rel)
        return t === null ? { status: 404, text: '' } : { status: 200, text: t }
      }
      if (method === 'PUT') {
        await files.write(rel, bodyText)
        if (rel === 'workspace/settings.json') await refresh()
        return json({ ok: true })
      }
      if (method === 'DELETE') {
        await files.remove(rel)
        return json({ ok: true })
      }
    }

    if (path.startsWith('/api/wallpaper')) {
      const w = await wallpaper(method, pathname, search, bodyText)
      if (w) return w
    }

    if (path === '/api/terminal' || path === '/api/terminal/stop') return terminalRoute(path, body)
    if (path === '/api/daemon' || path.startsWith('/api/daemon/')) {
      const d = await daemonRoute(method, path.replace(/^\/api\/daemon\/?/, ''), body)
      if (d) return d
    }

    switch (path) {
      case '/api/bootstrap':
        return json({ ok: true, theme: 'cursor-dark', version, unified: '/api/unified', remote: false })
      case '/api/unified':
        await refresh()
        return json({
          ok: true,
          origin,
          version,
          boot: 'browser',
          app: {
            base: `${origin}/api`,
            namespaces: ['bootstrap', 'state', 'chat', 'stop', 'running', 'confirm', 'version', 'unified'],
            pages: [],
          },
          model: linked(),
          websockets: [],
          defaults: {},
          browser: true,
        })
      case '/api/running':
        return json({ ok: true, runIds: runner.running() })
      case '/api/chat': {
        if (method !== 'POST') return json({ ok: false, error: 'not found' }, 404)
        await refresh()
        const { runId, prompt, ...extra } = body
        if (!runId || typeof prompt !== 'string') return json({ ok: false, error: 'a chat and words are needed' }, 400)
        return json(runner.start(String(runId), prompt, extra))
      }
      case '/api/stop':
        return json({ ok: true, stopped: runner.stop(String(body.runId || '')) })
      case '/api/confirm':
        return json({ ok: runner.answer(String(body.id || ''), !!body.ok, String(body.choice || '')) })
      case '/api/models':
        return models(search)
      case '/api/state': {
        if (method !== 'POST') return json({ ok: false, error: 'not found' }, 404)
        const doc = body || {}
        const rest = { ...(doc.settings || {}) }
        for (const k of SECRET_KEYS) {
          if (k in rest) {
            if (rest[k]) secretStore.set(k, rest[k])
            delete rest[k]
          }
        }
        await files.write('workspace/settings.json', JSON.stringify(rest, null, 2))
        if (doc.projects) await files.write('workspace/projects.json', JSON.stringify(doc.projects))
        await refresh()
        return json({ ok: true })
      }
      case '/api/log':
        if (method === 'POST') {
          logs.push(body)
          if (logs.length > 200) logs.shift()
        }
        return json({ ok: true })
      case '/flow/zod/chats':
        return json(method === 'POST' ? await chats.op(body) : { ok: true, chats: await chats.list() })
      case '/flow/zod/ui':
        if (method === 'POST') windowState = body || {}
        return json({ ok: true })
      case '/flow/zod/routines':
        return json({ ok: true, routines: [], safe: false, ui: {} }) // routines are the Routines page's (/api/schedules); this old folder list is empty
      case '/flow/llm/window':
        return json({ window: await windowFor(providerOf(settingsCache, secretStore.get('llmApiKey')), fetchImpl) })
      case '/api/compact':
        return json(await chats.compact(String(body.runId || '')))
      case '/api/notifications/op':
        return json(await notes.op(body))
      case '/api/updater/status':
        return json(updater.status())
      case '/api/updater/check':
        return json({ ok: true, ...(await updater.check()) })
      case '/api/updater/apply':
        return json(await updater.apply())
      case '/api/mentions':
        await refresh()
        return json({
          ok: true,
          items: await skills.mentions(
            new URLSearchParams(search).get('q') || '',
            new URLSearchParams(search).get('folder') ?? undefined,
          ),
        })
      case '/api/backup':
      case '/api/backup/run':
      case '/api/backup/restore':
        await refresh()
        return json(await backup.route(path, body))
      case '/api/connectors':
        return json(await connectors.list())
      case '/api/connectors/catalog':
        return json(await connectors.catalog())
      case '/api/workspace/browse':
        return json(await folders.browse(search))
      case '/api/workspace':
        return json({ ok: true, folder: '', name: '' })
      case '/api/schedules':
        return json({ ok: true, schedules: [] })
      case '/api/schedules/op':
        return json(await routines.op(String(body.op || ''), body.ref, body))
      case '/api/i18n':
        await refresh()
        return json(await i18n(method, search, bodyText))
      case '/api/colors':
        await refresh()
        return json(await make.colors(search))
      case '/api/ui':
        await refresh()
        return json(await make.ui(search))
      default:
        break
    }
    const conn = /^\/api\/connectors\/([^/]+)\/(connect|disconnect)$/.exec(path)
    if (conn && method === 'POST') return json(await connectors.op(decodeURIComponent(conn[1]), conn[2], body))
    if (path.startsWith('/api/')) return json(NOT_HERE, path.startsWith('/api/workspace') ? 200 : 404)
    return json({ ok: false, error: 'not found' }, 404)
  }

  return { handle, emit, runner, sockets, files, refresh, updater, logs, link, routines }
}

// ── the page side: fetch and WebSocket answered from the hub ───────────────────────────────────────────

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

async function installBrowserHub(win = window) {
  if (win.__zodBrowserHub) return win.__zodBrowserHub
  const real = win.fetch.bind(win)
  let version = '0.0.0'
  let build = ''
  const versionUrl = new URL('version.json', win.document.baseURI).href
  try {
    const v = await (await real(`${versionUrl}?t=${Date.now()}`, { cache: 'no-store' })).json()
    version = v.version || version
    build = v.build || ''
  } catch {}
  let secrets = {}
  try {
    const raw = win.localStorage.getItem('zod-browser:secrets')
    if (raw) secrets = JSON.parse(raw)
  } catch {}
  const adapter = (() => {
    try {
      return win.indexedDB ? idbAdapter() : memoryAdapter()
    } catch {
      return memoryAdapter()
    }
  })()
  const hub = createBrowserHub({
    files: createFileStore(adapter),
    secrets: {
      get: (k) => secrets[k] || '',
      set: (k, v) => {
        secrets[k] = v
        try {
          win.localStorage.setItem('zod-browser:secrets', JSON.stringify(secrets))
        } catch {}
      },
    },
    fetchImpl: real,
    libraryUrl: new URL('wallpapers/library.json', win.document.baseURI).href,
    version,
    build,
    versionUrl,
    origin: win.location.origin,
    applyUpdate: async () => {
      try {
        for (const k of await win.caches.keys()) await win.caches.delete(k)
        const reg = await win.navigator.serviceWorker?.getRegistration()
        await reg?.update()
      } catch {}
      win.location.reload()
    },
  })
  await hub.refresh()

  const w = /** @type {any} */ (win)
  w.fetch = async (input, init = {}) => {
    const url = new URL(
      typeof input === 'string' || input instanceof URL ? String(input) : input.url,
      win.location.href,
    )
    if (url.origin === win.location.origin && HUB_PATH.test(url.pathname)) {
      const method = init.method || (typeof input === 'object' && input.method) || 'GET'
      let body = init.body
      if (body === undefined && typeof input === 'object' && input.text) body = await input.clone().text()
      const r = await hub.handle(
        method,
        url.pathname,
        url.search,
        typeof body === 'string' ? body : body ? String(body) : '',
      )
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
  // look for a newer build every ten minutes and when the tab comes back; a tab nobody is looking at, with no chat answering, updates itself quietly
  const stop = new AbortController()
  const look = async () => {
    await hub.updater.check()
    if (hub.updater.available() && win.document.hidden && !hub.runner.running().length) void hub.updater.apply()
  }
  const timer = win.setInterval(look, 10 * 60 * 1000)
  stop.signal.addEventListener('abort', () => win.clearInterval(timer))
  win.document.addEventListener(
    'visibilitychange',
    () => {
      if (!win.document.hidden) void hub.updater.check()
    },
    { signal: stop.signal },
  )
  hub.stop = () => stop.abort()
  await pairFromAddress(win, hub)
  watchRoutines(win, hub, stop.signal)
  win.__zodBrowserHub = hub
  win.__zodBrowserMode = true
  win.document.documentElement.dataset.browserHub = '1'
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

/** Runs the daemon did while this page was closed show up in the Routines screen: brought in now and whenever the tab comes back. */
function watchRoutines(win, hub, signal) {
  void hub.routines.pullRuns()
  win.document.addEventListener(
    'visibilitychange',
    () => {
      if (!win.document.hidden) void hub.routines.pullRuns()
    },
    { signal },
  )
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
