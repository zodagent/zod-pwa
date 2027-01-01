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
import { createSessionChats, sessionIdOf } from './daemon-sessions.js'
import { createFolders } from './folders.js'
import { createI18n } from './i18n.js'
import { createLibrary as createSkills } from './library.js'
import { createMake } from './make.js'
import { createNotifications } from './notifications.js'
import { createCompleter, createModelLister, decisionOf, providerOf } from './provider.js'
import { createRoutines } from './routines.js'
import { createSelf } from './self.js'
import { createStatus } from './status.js'
import { createFileStore, memoryAdapter } from './store.js'
import { createUpdater } from './updates.js'
import { createLibrary, createWallpaperRoutes } from './wallpapers.js'

const json = (body, status = 200) => ({ status, json: body })
const NOT_HERE = {
  ok: false,
  error:
    'This needs the Zod daemon on your computer. Install it from https://www.zodagent.com/resources/download, then pair it in Settings.',
}
const SECRET_KEYS = ['llmApiKey', 'decisionApiKey']
const MODEL_SETTINGS = new Set(['llmBaseUrl', 'llmModel', 'decisionModel', 'decisionBaseUrl'])
// the look the setup screen sets: the appearance, the colour theme, the wallpaper (the window reads them as it always did)
const LOOK_OK = {
  appearance: (v) => ['dark', 'light', 'auto'].includes(v),
  colorTheme: (v) => typeof v === 'string' && /^[\w-]{1,40}$/.test(v),
  wallUrl: (v) => typeof v === 'string' && /^(https?:\/\/|\/)[^\s"')]{1,1500}$/.test(v),
  wallOn: (v) => typeof v === 'boolean',
}
// what a page may ask of the daemon besides pairing: calls with no body, and calls whose body is picked field by field (nothing else is passed on)
const DAEMON_PLAIN = new Set(['pause', 'resume', 'restart', 'quit', 'extension/install', 'sessions/clear'])
const DAEMON_WITH_BODY = {
  'sessions/remove': (b) => ({ id: String(b?.id || '') }),
  password: (b) => ({ password: String(b?.password || ''), current: String(b?.current || '') }),
}

export function createBrowserHub({
  files = createFileStore(memoryAdapter()),
  secrets = /** @type {any} */ ({}),
  fetchImpl = (url, init = undefined) => fetch(url, init),
  syncStatus = () => null, // how the daemon-backed storage stands (daemon-backed.js)
  version = '0.0.0',
  build = '',
  origin = '',
  applyUpdate = async () => {},
  versionUrl = 'version.json',
  libraryUrl = 'wallpapers/library.json',
  retryMs = 1200,
  raise = undefined,
  listener = null,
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
  const sessionChats = createSessionChats({ link })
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
  const notes = createNotifications({ files, emit, getSettings: () => settingsCache, raise })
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
    listener,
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
  const chats = createChats({
    files,
    emit,
    complete,
    fixedSize: async () => ({
      ...(await runner.fixedSize(settingsCache)),
      window:
        Number(settingsCache.contextWindow) ||
        (await windowFor(providerOf(settingsCache, secretStore.get('llmApiKey')), fetchImpl)),
    }),
    stop: async (id) => {
      runner.stop(id)
      for (let n = 0; n < 30 && runner.running().includes(id); n++) await new Promise((r) => setTimeout(r, 100))
    },
  })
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
    notes,
    updater,
    connectors,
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
    return { ready: p.ready, name: settingsCache.llmModel || 'openrouter/free', hasKey: !!p.key, base: p.base }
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
    return json({ ok: true, installed: st.running || st.paired, ...st, sync: syncStatus() })
  }
  const daemonPair = async (body) => {
    const r = await link.pair(body.code, body.port, body.url ? { url: body.url, password: body.password } : undefined)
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
  const daemonControl = async (sub, body = undefined) => {
    try {
      return json(await link.api('POST', `/api/daemon/${sub}`, body))
    } catch (e) {
      return json({ ok: false, error: e.message }, 409)
    }
  }

  /** Any other GET under /api/daemon/ goes to the daemon as it is, status included (the app's activity feed is one: a 404 means a daemon without it). */
  async function daemonGet(sub, search) {
    if (!/^[a-z][a-z0-9/_-]*$/i.test(sub)) return null
    try {
      const r = await link.api('GET', `/api/daemon/${sub}${search || ''}`, undefined, true)
      return json(r.json ?? { ok: false, error: 'no answer' }, r.status)
    } catch (e) {
      return json({ ok: false, error: e.message }, 409)
    }
  }

  /** The daemon's side of the app: status, pairing, pause and the like. */
  async function daemonRoute(method, sub, body, search = '') {
    if (method === 'GET' && sub === '') return daemonStatus()
    if (method === 'GET') return daemonGet(sub, search)
    if (method !== 'POST') return null
    if (sub === 'pair') return daemonPair(body)
    if (sub === 'unlink') return daemonUnlink()
    if (sub === 'start') return daemonStart()
    if (sub in DAEMON_WITH_BODY) return daemonControl(sub, DAEMON_WITH_BODY[sub](body))
    return DAEMON_PLAIN.has(sub) ? daemonControl(sub) : null
  }

  /** One request: returns { status, json } or { status, text }. `caller` is who asks ({ kind: 'owner' } or a third party's); with none it is the owner (the page). */
  async function handle(method, pathname, search = '', bodyText = '', _caller = undefined) {
    // every route here is the person's: settings, chats, library, wallpaper, theme, approvals. A third party (an MCP client) reaches the hub only through the step API (hub-host/steps.js).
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
      const mcpId = sessionIdOf(rel) // what an MCP client did through the daemon: a read-only chat, read from the daemon (daemon-sessions.js)
      if (method === 'GET' && pathname.endsWith('/')) {
        const entries = await files.list(rel)
        return json({ ok: true, entries: rel === 'chats' ? [...entries, ...(await sessionChats.entries())] : entries })
      }
      if (method === 'GET') {
        const t = mcpId ? await sessionChats.read(mcpId) : await files.read(rel)
        return t === null ? { status: 404, text: '' } : { status: 200, text: t }
      }
      if (mcpId && method === 'DELETE') return json(await sessionChats.remove(mcpId))
      if (mcpId) return json({ ok: true }) // a session is the daemon's record: the window cannot write it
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

    if (path === '/api/settings/patch' && method === 'POST') {
      // the setup screen sets the provider and the models: only these keys, merged into the settings (never a key or a permission)
      const patch = Object.fromEntries(
        Object.entries(body.patch || {}).filter(
          ([k, v]) => (MODEL_SETTINGS.has(k) && typeof v === 'string') || LOOK_OK[k]?.(v),
        ),
      )
      await setSettings(patch)
      return json({ ok: true, set: Object.keys(patch) })
    }
    const shot = /^\/api\/shots\/([\w-]{1,80})$/.exec(path) // a picture a tool returned (a screenshot), kept as a file of the hub
    if (shot && method === 'GET') {
      const dataUrl = await files.read(`shots/${shot[1]}.txt`)
      return dataUrl?.startsWith('data:') ? { status: 200, dataUrl } : { status: 404, text: '' }
    }
    if (path === '/api/terminal' || path === '/api/terminal/stop') return terminalRoute(path, body)
    if (path === '/api/daemon' || path.startsWith('/api/daemon/')) {
      const d = await daemonRoute(method, path.replace(/^\/api\/daemon\/?/, ''), body, search)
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
          listener: listener?.status?.() || { active: false },
          look: {
            appearance: settingsCache.appearance || 'dark',
            colorTheme: settingsCache.colorTheme || 'default',
            wallUrl: settingsCache.wallUrl || '',
          },
          decision: (() => {
            const d = decisionOf(settingsCache, (k) => secretStore.get(k))
            return {
              ready: !!d?.ready,
              name: d?.model || '',
              off: !!settingsCache.decisionOff,
              base: settingsCache.decisionBaseUrl || settingsCache.llmBaseUrl || '',
            }
          })(),
          websockets: [],
          defaults: {},
          browser: true,
        })
      case '/api/running':
        return json({ ok: true, runIds: runner.running() })
      case '/api/chat': {
        if (method !== 'POST') return json({ ok: false, error: 'not found' }, 404)
        await refresh()
        const { runId, prompt, caller: _c, writer: _w, ...extra } = body // a caller and its writer are given by the step API only (hub-host/steps.js), never by a request body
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
        if (method === 'POST' && body?.op === 'delete' && sessionIdOf(`chats/${body.id}.md`))
          return json(await sessionChats.remove(String(body.id)))
        return json(method === 'POST' ? await chats.op(body) : { ok: true, chats: await chats.list() })
      case '/flow/zod/ui':
        if (method === 'POST') windowState = body || {}
        return json({ ok: true })
      case '/flow/zod/routines':
        return json({ ok: true, routines: [], safe: false, ui: {} }) // routines are the Routines page's (/api/schedules); this old folder list is empty
      case '/flow/llm/window':
        return json({
          window: await windowFor(providerOf(settingsCache, secretStore.get('llmApiKey')), fetchImpl),
          ...(await runner.fixedSize(settingsCache)),
        })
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

  return {
    handle,
    emit,
    runner,
    sockets,
    files,
    refresh,
    updater,
    logs,
    link,
    routines,
    notes,
    settings: () => settingsCache,
  }
}
