// Zod Agent — Desktop app server.
//
// Per ARCHITECTURE-TARGET.md: this is the single Bun.serve() that owns 100% of
// application logic (storage, tools, background agents, chat/agent runs,
// the updater) behind a real HTTP + WebSocket API. The webview is a dumb
// client — it fetches/streams from here, it doesn't run the logic itself.
//
// The ONE thing that still goes over Electrobun's native RPC channel is the
// initial `hubInfo` handshake (see electrobun-webview-bridge.js): the webview
// needs to learn this server's dynamically-chosen port somehow, and RPC is
// the only channel available before that's known. Every other request —
// storage, tools, chat, background agents, updates, wallpaper caching —
// is a plain fetch()/WebSocket call against the routes below. This is
// deliberately the minimal exception, not "RPC kept temporarily" — there's
// nothing else planned to move off it.
//
// No auth: bound to 127.0.0.1 only — single-user, local-only desktop app
// (see ARCHITECTURE-TARGET.md §5.1/§5.2). Nothing else on the machine can
// reach this port from outside it, so there's no second party to authenticate
// against.

import { randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import { serve } from 'bun'
import { agentConfig, agentFirst, i18nAnswer, makeAnswer, modelsAnswer } from '../agent/provider.js'
import { createRunAuthority } from '../agent/run-authority.js'
import { startGitAutoSync } from '../backup/git-auto.js'
import { seedBuiltinRoutines } from '../core/builtin-routines.js'
import { seedDataReadmes } from '../core/data-readmes.js'
import { configFolder } from '../core/data-root.js'
import { effectiveSettings, onFolderSettings, readFolderSettings, saveFolderSettings } from '../core/folder-settings.js'
import { createLogger } from '../core/logger.js'
import { isSecret } from '../core/secrets.js'
import { appSettings, updateSettings } from '../core/settings.js'
import { testPath } from '../core/test-guard.js'
import { startUpdater } from '../desktop/updater.js'
import { currentName, fileNameOf, freeName, pictureOf, variantsOf } from '../desktop/wallpaper-files.js'
import { createWallpaperLibrary } from '../desktop/wallpaper-library.js'
import { namesNow } from '../desktop/wallpaper-names.js'
import { runChat } from '../runs/run-engine.js'
import { appWindowRoute } from './app-window.js'
import { BOOT } from './boot.js'
import { browserApi, browserSocket, browserSocketCheck } from './browser-routes.js'
import { chatRegistry, createRequestMemory, prepareChatRequest } from './chat-ingress.js'
import { announceConfirm } from './confirm-mirror.js'
import { createCoreRoutes } from './core-routes.js'
import { filesRoute } from './files-api.js'
import { startParts } from './host.js'
import { inside, linkOk, ownWindow, refuse } from './origin-guard.js'
import { createPhoneAccess, lanAddresses } from './phone-access.js'
import { remoteOf } from './request-identity.js'
import { watchSettings } from './settings-watch.js'
import { staticResponse } from './static-files.js'

const log = createLogger('Hub')

// Lazy import: electrobun/bun starts an RPC server on port 50000 as a side effect, so it is never imported eagerly (browser-server.js reuses this file).
let _openExternal = null
async function openExternal(targetUrl) {
  if (!_openExternal) {
    try {
      const { Utils } = await import('electrobun/bun')
      _openExternal = (u) => Utils.openExternal(u)
    } catch {
      _openExternal = (u) => log.info(`openExternal (no electrobun): ${u}`)
    }
  }
  return _openExternal(targetUrl)
}

const DEFAULT_PORT = Number(process.env.ZOD_HUB_PORT || 8790)
// Cached remote wallpapers live here, in the private config folder (a cache: never backed up, safe to delete; written by the cacheWallpaper RPC) and
// are served to the webview over loopback, bypassing the browser network
// process that crashes on external image loads.
const WALL_CACHE = testPath(
  'ZOD_WALLCACHE_DIR',
  process.env.ZOD_WALLCACHE_DIR,
  join(configFolder(), 'cache', 'wallpapers'),
)
mkdirSync(WALL_CACHE, { recursive: true })
const wallLibrary = createWallpaperLibrary({ dir: WALL_CACHE, log: createLogger('Wallpapers') })
try {
  wallLibrary.renameOldFiles(namesNow()) // pictures an earlier version saved under a hash get their own names
} catch (e) {
  createLogger('Wallpapers').warn('could not rename the old wallpaper files', { error: String(e?.message || e) })
}

const WALL_MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
}

function cors(res) {
  res.headers.set('access-control-allow-origin', '*')
  res.headers.set('access-control-allow-methods', 'GET, POST, PATCH, DELETE, OPTIONS')
  res.headers.set('access-control-allow-headers', '*')
  // Chrome's Private Network Access: without this an extension service worker's fetch to 127.0.0.1 is silently blocked (never pairs).
  res.headers.set('access-control-allow-private-network', 'true')
  return res
}

// Only a window's own requests are passed on. A browser marks every one (Sec-Fetch-*, or Origin on a cross-origin call and a WebSocket);
// this server's own calls to itself, connector programs and MCP clients do not, and keep reaching the app.

// every chat stream this process serves
const allChatSockets = new Set()

export function startLocalHub({ version = '2.0.0', bundledWallpapers = null, staticDir = null }) {
  try {
    seedDataReadmes() // a README in every folder of the data tree, written once when missing
    seedBuiltinRoutines() // the routines that come with Zod, written once when missing
  } catch (e) {
    log.warn('the data READMEs were not written', { error: String(e?.message || e) })
  }

  const stopGitAutoSync = startGitAutoSync() // a linked Git repository is backed up in the background when something changed (backup/git-auto.js)

  const chatClients = new Set() // ws -> chat streaming subscribers
  const reloadClients = new Map() // id -> ReadableStream controller (SSE for dev reload)

  // the connections, started once; routes that need them wait for it
  const featuresReady = startParts().catch((e) => {
    log.warn('parts of Zod failed to load', { error: String(e) })
  })

  const respond = (data, status = 200) =>
    cors(new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8' } }))

  // ── The window's /flow/* routes ─────────────────────────────────────────────
  // core keeps the search, the model provider and the system; the engine's own routes (and /mcp) are the Flows connector's (its `http` hook)
  const push = (patch) => broadcastChat({ type: 'chat', runId: null, event: { kind: 'state_patch', patch } })
  const coreRoutes = createCoreRoutes({ patch: push })
  // Zod changes itself: whoever edits workspace/settings.json shows in the open windows at once (hub/settings-watch.js watches it)
  watchSettings(push)
  onFolderSettings((c) => push({ folderSettings: c })) // the agent changed a setting in its folder's vault: the windows with that folder open show it
  // The LINKED text model is a different thing - Settings > Model provider, checked by run-engine.js's agentConfig.

  // ── Auto-updater (builds come from the public zod-releases repo) ────────────────────────────
  const updater = startUpdater(version, { isBusy: () => activeChats.size > 0 })

  // ── Interactive chat runs (runId -> { worker, ctrl }) ───────────────────────
  // Concurrency limit (ARCHITECTURE-TARGET.md §4.6/§5.11): interactive runs
  // and cron runs all ultimately go through worker threads, but nothing
  // previously capped how many could run at once — a burst (several runs
  // sending at the same time, or a cron firing mid-chat) could spawn an
  // unbounded number of Worker threads. Bounded here.
  // Raised from the original 6, which blocked normal multi-run use (a
  // handful of chats going at once was enough to hit "too many concurrent
  // runs"). Still bounded, not "unlimited": each run is a real OS thread + V8
  // isolate, so genuinely thousands running simultaneously would exhaust
  // memory/CPU rather than making anything faster. Override higher via
  // ZOD_MAX_CONCURRENT_CHATS if your machine can take it.
  const MAX_CONCURRENT_CHATS = Number(process.env.ZOD_MAX_CONCURRENT_CHATS || 50)
  const activeChats = new Map()
  // In-process listeners for chat events, alongside the WS broadcast above —
  // this lets external consumers await a run's own completion without a
  // webview or WebSocket involved at all: they register a listener here, call
  // chatStart() the exact same way the real UI does, and resolve once THIS
  // run's own done/error event fires.
  const localChatListeners = new Set()
  function broadcastChat(msg) {
    const str = JSON.stringify(msg)
    for (const c of chatClients) {
      if (c.readyState === WebSocket.OPEN) {
        try {
          c.send(str)
        } catch {}
      }
    }
    for (const fn of localChatListeners) {
      try {
        fn(msg)
      } catch {}
    }
  }
  // The settings the browser extension's side panel mirrors with the app, both ways (never a key or a secret). The panel reads them from
  // /api/panel/state and writes the ones in PANEL_WRITABLE through /api/panel/setting; a change made in the app reaches the panel as a
  // settings_changed event, one made in the panel reaches the app as a state_patch.
  const PANEL_KEYS = [
    'theme',
    'appearance',
    'colorTheme',
    'wallpaper',
    'wallpaperBlur',
    'reduceMotion',
    'uiFontSize',
    'codeFontSize',
    'answerFont',
    'uiLanguage',
    'responseLanguage',
    'userName',
    'llmModel',
    'llmBaseUrl',
    'yolo',
    'planMode',
    'workFolder',
  ]
  const panelSettings = (st) =>
    Object.fromEntries(PANEL_KEYS.filter((k) => st && st[k] !== undefined).map((k) => [k, st[k]]))
  let lastPanelSettings = ''
  // after the app saves: tell the panel (and any other window) what changed, once
  function announceSettings() {
    try {
      const now = panelSettings(appSettings()),
        str = JSON.stringify(now)
      if (str === lastPanelSettings) return
      const first = !lastPanelSettings
      lastPanelSettings = str
      if (!first) broadcastChat({ type: 'chat', runId: null, event: { kind: 'settings_changed', settings: now } })
    } catch {
      /* nothing saved yet */
    }
  }
  // "this chat is being answered", from the one place that actually knows: the run's work starts before the model has
  // produced a single token, and a window that opens mid-run never saw the beginning. Every meter in the UI reads this
  // instead of guessing from the first streamed message, which is why "working" used to appear late, or never.
  // A chat is "being answered" exactly while it is in activeChats, so the two change together, here and nowhere else.
  const markActive = (runId, entry) => {
    activeChats.set(runId, entry)
    try {
      broadcastChat({ type: 'chat', runId, event: { kind: 'run_state', runId, active: true } })
    } catch {
      /* no window watching */
    }
  }
  const markIdle = (runId) => {
    activeChats.delete(runId)
    try {
      broadcastChat({ type: 'chat', runId, event: { kind: 'run_state', runId, active: false } })
    } catch {
      /* no window watching */
    }
  }

  // ── Host calls: state that must outlive a single run/worker ────────────────
  // `timer` is a builtin tool that can't be self-contained inside a run: it
  // has to keep counting down after the run (and its worker thread) has
  // already finished. Owned here, in the long-lived main thread, and reached
  // via a small request/response protocol — for a worker-run chat,
  // chat-worker.js relays hostCall messages here over postMessage; for the
  // main-thread fallback and cron runs, it's called directly (no worker
  // boundary to cross — see chatStart's fallback branch and scheduler.js).
  //
  // There used to be an interactive confirmAsk gate here too — a SEPARATE
  // pause before any "ask"/"dangerous"-tier tool call (browser, agents, ...)
  // actually ran, requiring a human to explicitly approve it.
  // Removed: whatever's driving this app already made the decision
  // to call the tool in the first place, so asking it to
  // approve its own choice a second time was pure friction, not a real
  // safety boundary — see permissions.js and run-engine.js's
  // checkPermission, which now only ever hard-denies (hooks, an explicit
  // settings.permissions[name]:"deny"), never pauses to ask.
  const pendingConfirms = new Map() // id -> { settle(bool), runId }
  const timers = new Map() // id -> { timeout, at, message, runId }
  let timerSeq = 0

  async function hostHandler(call, payload, runId) {
    switch (call) {
      case 'timerSet': {
        const id = ++timerSeq
        const seconds = Math.max(1, Number(payload.seconds) || 60)
        const message = String(payload.message || 'Timer finished')
        const t = setTimeout(() => {
          timers.delete(id)
          broadcastChat({ type: 'chat', runId: null, event: { kind: 'timer_fired', runId, message } })
        }, seconds * 1000)
        t.unref?.()
        timers.set(id, { timeout: t, at: Date.now() + seconds * 1000, message, runId })
        return id
      }
      case 'timerList':
        return [...timers.entries()].map(([id, t]) => ({
          id,
          message: t.message,
          remainingSeconds: Math.max(0, Math.round((t.at - Date.now()) / 1000)),
        }))
      case 'timerCancel': {
        const t = timers.get(payload.id)
        if (!t) return false
        clearTimeout(t.timeout)
        timers.delete(payload.id)
        return true
      }
      case 'confirm': {
        // A tool wants the user's OK (terminal command, typing, deleting...). The UI shows an Allow / Deny card; no answer in 2 minutes = deny.
        const id = randomBytes(8).toString('hex')
        return await new Promise((resolve) => {
          const settle = (v, why) => {
            if (pendingConfirms.delete(id)) {
              clearTimeout(timer)
              announceConfirm(broadcastChat, runId, {
                kind: 'confirm_resolved',
                id,
                ok: !!v,
                choice: typeof v === 'string' ? v : undefined,
                why,
              })
              resolve(typeof v === 'string' ? v : !!v)
            }
          }
          const timer = setTimeout(() => settle(false, 'timed out'), 120000)
          pendingConfirms.set(id, { settle, runId })
          announceConfirm(broadcastChat, runId, {
            kind: 'confirm',
            id,
            mid: payload.mid,
            text: String(payload.text || ''),
            choices: Array.isArray(payload.choices) ? payload.choices : undefined,
          })
        })
      }
      default:
        return undefined
    }
  }
  const askPerson = (q) => hostHandler('confirm', { text: q.text }, null)
  void import('../connectors/apps.js').then((m) => m.setAppApproval(askPerson)).catch(() => {})
  void import('./mcp-server.js').then((m) => m.setMcpApproval(askPerson)).catch(() => {})
  // ── Chat worker pool ─────────────────────────────────────────────────────
  // Spawning `new Worker(chat-worker.js)` pays a fresh module-graph import on
  // every chatStart — measured ~500-900ms from POST to first event, a third
  // of a static flow's entire wall time. Instead: park a finished worker as
  // idle (its modules stay loaded) and let the next chatStart pop it; the
  // moment a worker is taken, a replacement is warmed in the background so
  // the pool refills while the run is still going. Workers stay
  // single-run-at-a-time — chatStart stamps st.runId on the worker and
  // done/error clears it — and the message dispatcher is attached ONCE per
  // worker here (attaching per run, as before, would stack duplicate
  // handlers on a reused worker, broadcasting every event N times). A
  // crashed worker is never parked.
  //
  // The slot count and the refill rule below exist to KEEP THE FINISHED
  // WORKER. Each worker thread owns module-level caches that only warm by
  // running — most importantly flow-index's jumpCache (makeJump builds the
  // tool index from every capability's wording; measured 179-210ms cold in routingOptions, i.e.
  // over a third of a static flow's client-visible time). With a single slot
  // and a refill-to-cap policy, the freshly spawned spare always occupied the
  // one slot by the time `done` arrived, so the warm worker was terminated
  // after its FIRST run and every run popped a never-run spare — paying the
  // cold jumpCache every single time (this is why browser-driven runs measured
  // ~300ms server-side while same-payload harness runs on a warm thread took
  // ~70ms). Two slots + refill-only-when-empty means: pop the warm finished
  // worker (LIFO), keep the already-booted spare parked, and never spawn a
  // cold spare that would evict the warm one at done-time.
  const IDLE_WORKERS = 2
  const idleWorkers = []
  const workerState = new WeakMap()

  // From source the worker is src/server/chat/chat-worker.js; in the built app it is bundled beside this file (bun/chat-worker.js, put there
  // by buildScripts/lib/build-workers.mjs), where "../chat/" does not exist: that missing file failed every chat run on the desktop app.
  const chatWorkerUrl = () => {
    const src = new URL('../chat/chat-worker.js', import.meta.url)
    return existsSync(fileURLToPath(src)) ? src : new URL('./chat-worker.js', import.meta.url)
  }

  function makeChatWorker() {
    let worker
    try {
      worker = new Worker(chatWorkerUrl(), { type: 'module' })
    } catch (spawnErr) {
      log.warn('chatStart: worker spawn failed, falling back to the main thread', String(spawnErr?.message || spawnErr))
      return null
    }
    const st = { runId: null, rawRunId: null, crashed: false }
    workerState.set(worker, st)
    worker.on('online', () => {
      // Warm the routing jump as soon as the thread is up (see chat-worker's
      // 'warm' handler) — cache state is per-thread, so every worker has to
      // build its own; doing it at boot keeps it off the first run.
      try {
        worker.postMessage({ type: 'warm' })
      } catch {}
    })
    worker.on('message', (msg) => onWorkerMessage(msg))
    const onWorkerMessage = (msg) => {
      if (!msg) return
      const runId = msg.runId || st.runId
      if (msg.type === 'event') {
        broadcastChat({ type: 'chat', runId, event: msg.event })
      } else if (msg.type === 'log') {
        // Re-emitted from chat-worker.js's own logger.js instance (a
        // separate module registry in the worker thread) — replay it
        // through this thread's logger so get_logs and the console
        // see the full run, not just what happened outside the worker.
        const method = msg.level.toLowerCase()
        const workerLog = createLogger(msg.context)
        if (typeof workerLog[method] === 'function') workerLog[method](...msg.args)
      } else if (msg.type === 'done') {
        markIdle(runId)
        st.runId = null
        if (st.crashed) {
          try {
            worker.terminate()
          } catch {}
        } else if (idleWorkers.length < IDLE_WORKERS) idleWorkers.push(worker)
        else {
          try {
            worker.terminate()
          } catch {}
        }
      } else if (msg.type === 'hostCall') {
        hostHandler(msg.call, { ...msg.payload, runId }, st.rawRunId)
          .then((value) => {
            try {
              worker.postMessage({ type: 'hostCallResult', callId: msg.callId, value })
            } catch {}
          })
          .catch(() => {
            try {
              worker.postMessage({ type: 'hostCallResult', callId: msg.callId, value: undefined })
            } catch {}
          })
      }
    }
    worker.on('error', (e) => {
      st.crashed = true
      const runId = st.runId
      if (runId) {
        const event = { kind: 'error', runId, text: String(e?.message || e) }
        broadcastChat({ type: 'chat', runId, event })
        markIdle(runId)
        st.runId = null
      }
      const i = idleWorkers.indexOf(worker)
      if (i >= 0) idleWorkers.splice(i, 1)
      try {
        worker.terminate()
      } catch {}
    })
    return worker
  }

  function warmChatWorker() {
    // Only when the pool is EMPTY — not up to the cap. Refilling to the cap
    // parks a never-run cold spare next to the warm finished worker; the
    // next done() then sees the cap reached and terminates the WARM one
    // (the cold spare is the more recent push), throwing away every cache
    // the thread had built. With the empty-only rule the pool settles at
    // [booted spare, warm finished] and chatStart's LIFO pop keeps handing
    // the warm one back.
    if (idleWorkers.length) return
    const w = makeChatWorker()
    if (w) idleWorkers.push(w)
  }

  // A retry of a start the server already took (a flaky tunnel, a double click) carries the same requestId: it gets the same run back
  // instead of starting a second one (idempotent submission, as in pi-durable). Remembered for a few minutes, bounded.
  const requestMemory = createRequestMemory()
  async function chatStart(params, authority) {
    const requestId = typeof params.requestId === 'string' && params.requestId ? params.requestId.slice(0, 120) : ''
    const seen = requestMemory.duplicate(requestId)
    if (seen) return seen
    const started = await chatStartNew({ ...params, authority })
    if (requestId && started?.ok && started.runId) requestMemory.remember(requestId, started.runId)
    return started
  }
  async function chatStartNew(params) {
    const runId = params.runId || crypto.randomUUID()
    params = { ...params, runId }
    if (activeChats.has(runId)) return { ok: false, error: 'run already active', runId }
    if (activeChats.size >= MAX_CONCURRENT_CHATS) {
      return { ok: false, error: `too many concurrent runs (max ${MAX_CONCURRENT_CHATS}) — wait for one to finish` }
    }
    // The agent (pi-durable) has one owner: the main thread. A chat it will drive never goes to a worker.
    const worker = agentFirst(params.settings) ? null : idleWorkers.pop() || makeChatWorker()
    if (worker) {
      const st = workerState.get(worker)
      st.runId = runId
      st.rawRunId = params.runId
      st.crashed = false
      markActive(runId, { worker, ctrl: { stopped: false } })
      worker.postMessage({ type: 'run', req: params, runId })
      warmChatWorker() // refill the pool for the NEXT run while this one runs
      return { ok: true, runId }
    }
    // Main-thread fallback: no postMessage boundary, so host and submission callbacks stay direct.
    const ctrl = { stopped: false }
    markActive(runId, { worker: null, ctrl })
    const emit = (event) => broadcastChat({ type: 'chat', runId, event })
    const hostCall = (call, payload) => hostHandler(call, { ...payload, runId }, params.runId)
    runChat(params, emit, ctrl, hostCall)
      .catch((e) => emit({ kind: 'error', runId: params.runId, text: String(e?.message || e) }))
      .finally(() => markIdle(runId))
    return { ok: true, runId }
  }
  // what stopping a chat also stops: the lines it left itself, and the terminals it started
  async function stopRunWork(runId) {
    const terminals = await import('../agent/terminal-task.js')
      .then(({ stopTerminalsForRun }) => stopTerminalsForRun(runId))
      .catch(() => 0)
    return terminals > 0
  }
  async function chatStop(runId) {
    for (const [, c] of pendingConfirms) if (c.runId === runId) c.settle(false)
    // Stop means stop: a chat's own queued lines and the ones waiting for their time go with it, so a self-dialogue
    // cannot outlive the button that was pressed to end it (this is what "stop" was unable to do before).
    const childStopped = await stopRunWork(String(runId || ''))
    const entry = activeChats.get(runId)
    if (!entry) return { ok: true, stopped: childStopped }
    entry.ctrl.stopped = true
    if (entry.worker) {
      // Worker-thread path: ctrl here is a main-thread-only object, disconnected
      // from the worker's own ctrl — the "stop" message (handled in
      // chat-worker.js, which looks the ctrl up by this runId since a pooled
      // worker may have run other jobs before this one) is what actually
      // reaches the running provider.abort().
      try {
        entry.worker.postMessage({ type: 'stop', runId })
      } catch {}
    } else {
      // Main-thread fallback path (worker threads unavailable): this ctrl IS
      // the one runLoop wired ctrl.abort onto, so call it directly.
      entry.ctrl.abort?.()
    }
    return { ok: true, stopped: true }
  }

  // ── Wallpaper caching (download/save server-side, serve over /zwall/) ──────
  // A wallpaper is shown from a copy kept on this computer, so it is read from the disk and never downloaded again. Only the previews in the
  // picker are small and rough; the wallpaper itself keeps its detail: up to 4K, nearly lossless (a picture already smaller is not enlarged),
  // so it is sharp on a big or high-density screen and still a fraction of the size of a 10 MB original. Falls back to the original file if
  // sharp isn't available / fails.
  async function makeDisplayCopy(fpath, baseName) {
    const displayName = variantsOf(baseName).hq
    const displayPath = join(WALL_CACHE, displayName)
    if (!existsSync(displayPath)) {
      try {
        const sharp = (await import('sharp')).default
        await sharp(fpath, { failOn: 'none' })
          .rotate()
          .resize(3840, 3840, { fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 92, chromaSubsampling: '4:4:4' }) // mozjpeg made the first use of a picture take seconds longer for a few KB
          .toFile(displayPath)
      } catch (e) {
        log.warn('wallpaper: display copy failed, serving original', { error: String(e?.message || e) })
      }
    }
    return existsSync(displayPath) ? `${selfUrl()}/zwall/${displayName}` : null
  }
  async function cacheWallpaper(remoteUrl) {
    if (!remoteUrl || !/^https?:\/\//i.test(remoteUrl)) return { ok: false, error: 'invalid url' }
    mkdirSync(WALL_CACHE, { recursive: true })
    const fname = fileNameOf(remoteUrl) // its own name: knight-reading-in-rain-01.png
    const fpath = join(WALL_CACHE, fname)
    const thumbName = variantsOf(fname).thumb
    const thumbPath = join(WALL_CACHE, thumbName)
    if (!existsSync(fpath)) {
      // WallWidgy's own storage (raw.githubusercontent.com) rate-limits under
      // the bursty parallel batches _cacheRemoteWallpapers() fires on every
      // wallpaper refresh — confirmed live via "503 Backend.max_conn reached"
      // — so a bare single-shot fetch left a chunk of that batch permanently
      // uncached (stuck on the picker's loading spinner) on nothing more than
      // a transient CDN hiccup. Two retries with a short backoff absorbs that
      // without meaningfully slowing down a real, permanent failure.
      let r, lastErr
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) await new Promise((res) => setTimeout(res, 400 * attempt))
        try {
          r = await fetch(remoteUrl, { headers: { 'user-agent': 'ZodAgent/1.0' }, signal: AbortSignal.timeout(8000) }) // never hold a connection longer than that
        } catch (e) {
          lastErr = e
          continue
        }
        if (r.ok || (r.status !== 503 && r.status !== 429)) break
      }
      if (!r) return { ok: false, error: `fetch failed: ${String(lastErr?.message || lastErr)}` }
      if (!r.ok) return { ok: false, error: `fetch failed ${r.status}` }
      await Bun.write(fpath, await r.arrayBuffer())
    }
    // the preview and the sharp copy are made at the same time (they read the same file and do not depend on each other)
    const makeThumb = async () => {
      if (existsSync(thumbPath)) return
      try {
        const sharp = (await import('sharp')).default
        await sharp(fpath, { failOn: 'none' })
          .resize(200, 200, { fit: 'cover' })
          .jpeg({ quality: 70 })
          .toFile(thumbPath)
      } catch (e) {
        log.warn('cacheWallpaper: thumbnail generation failed, falling back to full image', {
          error: String(e?.message || e),
        })
      }
    }
    try {
      ;(await import('../desktop/wallpaper-names.js')).learn(remoteUrl)
    } catch {
      /* the name is a nicety */
    }
    const [display] = await Promise.all([makeDisplayCopy(fpath, fname), makeThumb()])
    const local = display || `${selfUrl()}/zwall/${fname}`
    const thumb = existsSync(thumbPath) ? `${selfUrl()}/zwall/${thumbName}` : local
    return { ok: true, url: local, thumb }
  }
  async function saveCustomWallpaper(dataUrl, name) {
    mkdirSync(WALL_CACHE, { recursive: true })
    const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl)
    if (!match) return { ok: false, error: 'invalid data url' }
    const buf = Buffer.from(match[2], 'base64')
    // NOTE: `name` (as sent by the client) already carries its own extension —
    // matches the original RPC handler's behavior exactly.
    const fname = freeName(WALL_CACHE, name || 'custom.png') // the file keeps its own name (photo.png, then photo-2.png)
    const fpath = join(WALL_CACHE, fname)
    await Bun.write(fpath, buf)
    const local = (await makeDisplayCopy(fpath, fname)) || `${selfUrl()}/zwall/${fname}`
    return { ok: true, url: local }
  }
  // Remove an uploaded (custom) wallpaper — the cache file plus every
  // derivative generated from it. Only names inside WALL_CACHE are deletable:
  // the strict charset (no "/", no "..") pins resolution to that directory, and
  // bundled /zwall-asset/ wallpapers never come through here at all.
  //
  // The requested name is rarely the upload itself: saveCustomWallpaper serves
  // the resized `display_<file>.jpg` copy, so deleting just that name would
  // orphan the original bytes (and, for remote wallpapers, the thumb). Derive
  // both stems from the requested name and sweep every cache file that belongs
  // to it — each upload is prefixed with its own timestamp/sha1, so a stem
  // never collides with a neighbouring wallpaper.
  async function deleteWallpaper(target) {
    if (!target || typeof target !== 'string') return { ok: false, error: 'invalid url' }
    const m = /\/zwall\/([^/?#]+)/.exec(target)
    if (!m) return { ok: false, error: 'not a cached wallpaper' }
    let name
    try {
      name = decodeURIComponent(m[1])
    } catch {
      return { ok: false, error: 'invalid name' }
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.includes('..')) return { ok: false, error: 'invalid name' }
    const stems = new Set()
    for (const s of [
      name,
      pictureOf(name),
      name.startsWith('hq_')
        ? name.slice('hq_'.length).replace(/\.jpg$/, '')
        : name.startsWith('display_')
          ? name.slice('display_'.length).replace(/\.jpg$/, '')
          : name,
    ]) {
      if (!s) continue
      stems.add(s)
      const noExt = s.replace(/\.[A-Za-z0-9]+$/, '')
      if (noExt) stems.add(noExt)
    }
    const owned = (f) =>
      [...stems].some(
        (s) =>
          f === s || f.startsWith(`${s}.`) || f === `hq_${s}.jpg` || f === `display_${s}.jpg` || f === `thumb_${s}.jpg`,
      )
    let removed = 0
    let files = []
    try {
      files = readdirSync(WALL_CACHE)
    } catch {
      return { ok: false, error: 'cache unreadable' }
    }
    for (const f of files) {
      if (!/^[A-Za-z0-9._-]+$/.test(f) || f.includes('..') || !owned(f)) continue
      try {
        const fp = join(WALL_CACHE, f)
        if (!statSync(fp).isDirectory()) {
          rmSync(fp, { force: true })
          removed++
        }
      } catch (e) {
        log.warn('deleteWallpaper: could not remove', { file: f, error: String(e?.message || e) })
      }
    }
    return { ok: true, removed }
  }
  let selfPort = null
  const phone = createPhoneAccess({ mainPort: () => selfPort, log })
  const selfUrl = () => `http://127.0.0.1:${selfPort}`

  // ── Export / import (ARCHITECTURE-TARGET.md §4.4) ───────────────────────────
  // ── /api/* — everything that used to be an RPC `request` handler in
  // main.js now lives here as a real HTTP route.
  // A client that is not on this computer (LAN access via ZOD_WAN) can chat, but may not use the terminal or desktop tools:
  // this server has no login, so remote shell access must never be reachable through it. ZOD_REMOTE_DESKTOP=1 lifts that (trusted network only).
  // A tunnel or reverse proxy (ssh -R, cloudflared, nginx) reaches this server FROM 127.0.0.1, so the address alone would make a caller from the
  // internet look local: request-identity.js is the one rule every route (the API, the extension's WebSocket, /mcp) uses.

  async function handleApi(req, url, remote = false) {
    const seg = url.pathname.slice('/api/'.length).split('/').filter(Boolean)
    const method = req.method
    const body = async () => {
      try {
        return await req.json()
      } catch {
        return {}
      }
    }

    // A caller that is not at this computer is READ-ONLY unless this deployment authenticated it (ZOD_ACCESS_PASSWORD is checked before any route
    // below) or explicitly treats it as the local desktop (ZOD_REMOTE_DESKTOP makes remoteOf() return false). Without that, it may chat and read
    // the redacted app state it boots from, but it may not write state, run server tools, or read this computer's files or credentials.
    const untrustedRemote = remote && !process.env.ZOD_ACCESS_PASSWORD
    const remoteDenied = (what) =>
      respond(
        {
          ok: false,
          error:
            what +
            ' can only be used on the computer Zod runs on' +
            (process.env.ZOD_ACCESS_PASSWORD ? '' : ' (set ZOD_ACCESS_PASSWORD to allow an authenticated remote)'),
        },
        403,
      )
    if (untrustedRemote) {
      if (['steer', 'stop'].includes(seg[0])) return remoteDenied('run control')
      if (['workspace', 'export', 'import'].includes(seg[0])) return remoteDenied('that area')
      if (
        method !== 'GET' &&
        ['state', 'tools', 'updater', 'open-url', 'wallpaper', 'attachments', 'files', 'workspace'].includes(seg[0])
      )
        return remoteDenied('that change')
    }

    try {
      // /api/files/<path> — the one files API (files-api.js): GET, PUT, DELETE on workspace/ and state/, this computer only
      if (seg[0] === 'files') {
        let rel = ''
        try {
          rel = decodeURIComponent(url.pathname.slice('/api/files/'.length))
        } catch {
          return respond({ ok: false, error: 'that path is not valid' }, 400)
        }
        return cors(await filesRoute(req, rel, { remote }))
      }
      // /api/schedules/* (routines) and /api/connectors/* (MCP servers)
      if (seg[0] === 'schedules' || seg[0] === 'connectors') {
        await featuresReady
        const bodyNow = method === 'GET' ? {} : await body()
        const r =
          seg[0] === 'schedules'
            ? await (await import('../schedules/server.js')).routinesApi(seg.slice(1), method, bodyNow, { remote })
            : await (await import('../connectors/server.js')).connectorHooks.api(seg.slice(1), method, bodyNow, url, {
                remote,
                req,
              })
        if (r instanceof Response) return cors(r)
        if (r) return respond(r.json, r.status || 200)
      }
      // /api/terminal — the background processes the agent started (this computer only); POST /api/terminal/stop { id } stops one
      if (seg[0] === 'terminal') {
        if (remote) return respond({ ok: false, error: 'the terminal is for the computer Zod runs on' }, 403)
        const tm = await import('../agent/terminal.js')
        if (method === 'POST' && seg[1] === 'stop') {
          try {
            const b = await body()
            return respond({ ok: true, ...(await tm.stop(String(b.id || ''))) })
          } catch (e) {
            return respond({ ok: false, error: String(e?.message || e) }, 400)
          }
        }
        if (method === 'GET') return respond({ ok: true, enabled: tm.enabled(), processes: await tm.list() })
      }
      // /api/browser — the Chrome extension: status, pairing token, its folder and setup (hub/browser-routes.js)
      if (seg[0] === 'browser' || seg[0] === 'daemon') {
        const out = await browserApi({ method, seg, body, remote, version, address: selfUrl() })
        if (out?.zip)
          return new Response(out.zip, {
            headers: {
              'content-type': 'application/zip',
              'content-disposition': 'attachment; filename="zod-browser-extension.zip"',
            },
          })
        if (out) return respond(out.json, out.status || 200)
      }
      // /api/compact — summarise a chat's older messages now, so a long chat keeps going
      if (seg[0] === 'compact' && method === 'POST') {
        const b = await body()
        try {
          const { compactAgent } = await import('../agent/engine-host.js')
          return respond(await compactAgent(String(b.runId || ''), String(b.instructions || '')))
        } catch (e) {
          return respond({ ok: false, reason: String(e?.message || e) }, 400)
        }
      }
      // /api/folder-settings — a folder's own settings, kept in <folder>/.zod/settings.json: GET ?folder= (null when it has none yet), POST { folder, settings } (this computer only)
      if (seg[0] === 'folder-settings' && seg.length === 1) {
        if (remote) return respond({ ok: false, error: 'only on the computer Zod runs on' }, 403)
        try {
          if (method === 'GET')
            return respond({ ok: true, settings: readFolderSettings(url.searchParams.get('folder')) })
          if (method === 'POST') {
            const b = await body()
            saveFolderSettings(b?.folder, b?.settings)
            return respond({ ok: true })
          }
        } catch (e) {
          return respond({ ok: false, error: String(e?.message || e) }, 400)
        }
      }
      // /api/workspace — the folder the agent codes in: GET its name, GET /browse?path= the folders under a path (to pick one)
      if (seg[0] === 'workspace') {
        const ws = await import('../agent/workspace.js')
        try {
          if (method === 'GET' && seg[1] === 'browse')
            return respond({ ok: true, ...ws.browse(url.searchParams.get('path') || '') })
          if (method === 'GET' && seg[1] === 'raw') {
            // a file as it is (a picture, a PDF) for the panel's preview: inside the folder, and not too big
            const f = ws.rawFile(url.searchParams.get('path') || '')
            return new Response(f.bytes, {
              headers: {
                'content-type': f.type,
                'content-length': String(f.bytes.length),
                'x-content-type-options': 'nosniff',
                'content-security-policy': 'sandbox',
              },
            })
          }
          if (method === 'GET' && seg[1] === 'find')
            return respond({ ok: true, files: ws.findFiles(url.searchParams.get('q') || '') })
          if (method === 'GET' && seg[1] === 'tree') {
            const path = url.searchParams.get('path') || '.'
            return respond({ ok: true, path, entries: ws.treeOf(path).filter((e) => e.name !== '.git') })
          }
          if (method === 'GET' && seg[1] === 'file') {
            const f = ws.readFileIn(url.searchParams.get('path') || '')
            const cut = f.content.length > 200_000
            return respond({
              ok: true,
              path: f.path,
              size: f.size,
              cut,
              content: cut ? f.content.slice(0, 200_000) : f.content,
            })
          }
          if (method === 'GET' && !seg[1]) return respond({ ok: true, ...(await ws.workspaceInfo()) })
        } catch (e) {
          return respond({ ok: false, error: String(e?.message || e) }, 400)
        }
      }
      // /api/attachments — files attached in the chat and files the agent made (agent/files.js). POST: the raw bytes, x-file-name / content-type
      // headers -> { file }. GET: the list. GET /:id: the file itself (?download=1 as an attachment).
      if (seg[0] === 'attachments') {
        if (method === 'GET' && remote)
          return respond({ ok: false, error: 'attachments are only available on the computer Zod runs on' }, 403)
        const fl = await import('../agent/files.js')
        if (method === 'POST' && seg.length === 1) {
          try {
            const name = decodeURIComponent(req.headers.get('x-file-name') || 'file')
            const bytes = Buffer.from(await req.arrayBuffer())
            return respond({
              ok: true,
              file: fl.saveFile(name, bytes, { type: req.headers.get('content-type') || '' }),
            })
          } catch (e) {
            return respond({ ok: false, error: String(e?.message || e) }, 400)
          }
        }
        if (method === 'GET' && seg.length === 1) return respond({ ok: true, files: fl.listFiles() })
        if (method === 'GET' && seg.length === 2) {
          const f = fl.getFile(decodeURIComponent(seg[1]))
          if (!fl.fileExists(f)) return respond({ ok: false, error: 'no such file' }, 404)
          const dl = url.searchParams.get('download')
          return new Response(fl.fileBytes(f), {
            headers: {
              'content-type': f.type,
              'content-length': String(f.size),
              'content-disposition': `${dl ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
              'x-content-type-options': 'nosniff',
              ...(/html|svg|xml/.test(f.type) && !dl ? { 'content-security-policy': 'sandbox' } : {}),
            },
          })
        }
        // POST /:id/save — the desktop app's download: a copy in ~/Downloads (a webview cannot always save a link itself), shown in its folder
        if (method === 'POST' && seg[2] === 'save') {
          if (remote) return respond({ ok: false, error: 'open the link in your browser to download it' }, 403)
          const f = fl.getFile(decodeURIComponent(seg[1]))
          if (!fl.fileExists(f)) return respond({ ok: false, error: 'no such file' }, 404)
          const dir = join(homedir(), 'Downloads')
          mkdirSync(dir, { recursive: true })
          const dot = f.name.lastIndexOf('.')
          const stem = dot > 0 ? f.name.slice(0, dot) : f.name,
            ext = dot > 0 ? f.name.slice(dot) : ''
          let target = join(dir, f.name),
            n = 1
          while (existsSync(target)) target = join(dir, `${stem} (${n++})${ext}`)
          writeFileSync(target, fl.fileBytes(f))
          openExternal(`file://${dir}`).catch?.(() => {})
          return respond({ ok: true, path: target })
        }
        return respond({ ok: false, error: 'no such files route' }, 404)
      }
      // /api/notifications/op — the window's way to change the notifications (the server is their one writer)
      if (seg[0] === 'notifications' && seg[1] === 'op' && method === 'POST') {
        await featuresReady
        if (untrustedRemote) return remoteDenied('that change')
        const R = await import('../core/notifications.js')
        const r = R.notificationsOp(await body())
        return respond(r.error ? { ok: false, error: r.error } : { ok: true, ...r }, r.error ? 400 : 200)
      }
      // the backup (server/backup/backup.js) is one complete file: the app document, state, the event ledger and each part's own data. It is only
      // kept in the person's own private Git repository, local only (a remote caller must not get its history):
      // /api/backup/git[/link|push|pull|unlink] — the same backup, kept in the person's own private Git repository (backup/git-sync.js)
      if (seg[0] === 'backup' && seg[1] === 'git') {
        if (remote)
          return respond({ ok: false, error: 'the Git backup can only be used on the computer Zod runs on' }, 403)
        await featuresReady
        try {
          const G = await import('../backup/git-sync.js')
          if (!seg[2] && method === 'GET') {
            const { autoStatus } = await import('../backup/git-auto.js')
            return respond({ ok: true, ...(await G.status()), auto: autoStatus() })
          }
          if (method !== 'POST') return respond({ ok: false, error: 'no such backup route' }, 404)
          if (seg[2] === 'link') return respond({ ok: true, ...(await G.link(await body())) })
          if (seg[2] === 'push') return respond(await G.push())
          if (seg[2] === 'pull') return respond(await G.pull())
          if (seg[2] === 'unlink') return respond({ ok: true, ...(await G.unlink()) })
          return respond({ ok: false, error: 'no such backup route' }, 404)
        } catch (e) {
          return respond({ ok: false, error: String(e?.message || e) }, 400)
        }
      }
      if (seg[0] === 'state' && seg.length === 1 && method === 'POST') {
        // The window saves its settings as one document ({ settings, ... }), raw or in the older { data } wrapper. Only `settings` is the
        // window's to write: the chats and the notifications are files the server writes. The settings go to settings.json, and the secrets
        // among them to private/ (core/settings.js). A secret the document does not carry is kept; a caller that is not at this computer
        // cannot set one at all.
        const text = await req.text()
        if (!text) return respond({ ok: false, error: 'missing data' }, 400)
        let doc
        try {
          doc = JSON.parse(text)
          if (doc && typeof doc === 'object' && Object.keys(doc).length === 1 && 'data' in doc)
            doc = typeof doc.data === 'string' ? JSON.parse(doc.data) : doc.data
        } catch (_e) {
          return respond({ ok: false, error: 'missing data' }, 400)
        }
        if (!doc || typeof doc !== 'object' || Array.isArray(doc))
          return respond({ ok: false, error: 'missing data' }, 400)
        const incoming = doc.settings
        if (incoming && typeof incoming === 'object' && !Array.isArray(incoming))
          updateSettings((cur) => {
            const next = {}
            for (const [k, v] of Object.entries(incoming)) if (!isSecret(k, v) || !remote) next[k] = v
            for (const [k, v] of Object.entries(cur)) if (isSecret(k, v) && !(k in next)) next[k] = v
            return next
          })
        announceSettings()
        return respond({ ok: true })
      }
      // /api/chat, /api/stop — interactive run control (events stream over /zod-chat)
      // origin is always forced to "ui" here, never trusted from the request
      // body — this is the ONLY code path allowed to unlock the built-in LLM
      // provider (run-engine.js's runLoop). Every other entry point
      // (scheduler.js crons) also requires a configured provider.
      if (seg[0] === 'chat' && seg.length === 1 && method === 'POST') {
        const params = prepareChatRequest(await body(), {
          remote,
          authenticated: !untrustedRemote,
          settings: effectiveSettings(), // the working folder's own settings lie over the app's
        })
        return respond(await chatStart(params, params.authority))
      }
      if (seg[0] === 'stop' && seg.length === 1 && method === 'POST') {
        if (remote) return respond({ ok: false, error: 'stopping is only available on the computer Zod runs on' }, 403)
        const { runId } = await body()
        return respond(await chatStop(runId))
      }
      // /api/running — which chats the server is answering right now. A window that opens (or reloads) mid-run never saw
      // the run_state that started, and the working meter has to be true for it from the first paint, not when the next
      // token happens to land.
      if (seg[0] === 'running' && seg.length === 1 && method === 'GET') {
        return respond({ ok: true, runIds: [...activeChats.keys()] })
      }
      // /api/unified — the single-origin contract. Everything the product speaks (SPA, app API, WebSockets) is served by this one
      // server; discoverable instead of hard-coded, so no client has to know the hub port.
      // /api/models — what the linked provider offers: GET {address}/models with the saved key (the key stays on this computer), as ids
      // /api/i18n — the window's labels in another language, translated once by the linked model (GET what is kept, POST to translate more)
      if (/^(models|i18n)$/.test(seg[0]) && seg.length === 1 && (seg[0] === 'i18n' || method === 'GET'))
        return respond(await (seg[0] === 'i18n' ? i18nAnswer : modelsAnswer)(req, appSettings()))
      if (/^(colors|ui)$/.test(seg[0]) && method === 'GET') return respond(await makeAnswer(req, appSettings()))
      if (seg[0] === 'unified' && seg.length === 1 && method === 'GET') {
        const origin = new URL(req.url).origin
        let linked = { ready: false, name: '', hasKey: false }
        try {
          const cfg = agentConfig(appSettings())
          linked = { ready: cfg.ready, name: cfg.model, hasKey: !!cfg.apiKey } // only whether there is a key, never the key
        } catch {
          /* no settings saved yet */
        }
        return respond({
          ok: true,
          origin,
          version,
          boot: BOOT, // changes whenever the server restarts: an open window reloads itself to run the new code
          app: {
            base: `${origin}/api`,
            namespaces: [
              'bootstrap',
              'state',
              'runs',
              'trace',
              'tools',
              'chat',
              'stop',
              'running',
              'confirm',
              'version',
              'updater',
              'open-url',
              'wallpaper',
              'log',
              'export',
              'import',
              'unified',
            ],
            pages: ['/flow/*'],
          },
          // The text model the person linked in Settings > Model provider; the app runs no on-device model.
          model: linked,
          websockets: [`${origin.replace(/^http/, 'ws')}/zod-chat`, `${origin.replace(/^http/, 'ws')}/zod-reload`],
          defaults: { hubPort: DEFAULT_PORT },
        })
      }
      // /api/confirm — the user's answer to an Allow / Deny card
      if (seg[0] === 'confirm' && seg.length === 1 && method === 'POST') {
        if (remote || !ownWindow(req.headers, url))
          return respond({ ok: false, error: 'only Zod’s own window may answer an approval' }, 403)
        const { id, ok, choice } = await body()
        const c = pendingConfirms.get(id)
        if (c) c.settle(typeof choice === 'string' && choice ? choice : !!ok) // a picked choice settles with its id, Allow / Deny with true / false
        return respond({ ok: !!c })
      }
      // /api/version
      if (seg[0] === 'version' && seg.length === 1 && method === 'GET') {
        return respond({ version })
      }
      if (seg[0] === 'version' && seg[1] === 'remote' && method === 'GET') {
        try {
          const m = await import('../desktop/github-release.js').then((g) => g.fetchManifest())
          return respond({ version: m.version || null })
        } catch {
          return respond({ version: null })
        }
      }
      // /api/network — Settings > Phone: the address to scan to open Zod on a phone (hub/phone-access.js). ZOD_WAN=1 already listens on the
      // network, so there the plain addresses are shown; otherwise Phone access is switched on and off here, from this computer only.
      if (seg[0] === 'network' && method === 'GET' && seg.length === 1) {
        if (!process.env.ZOD_WAN) return respond({ ok: true, ...phone.status() })
        const urls = lanAddresses().map((a) => `http://${a.address}:${selfPort}`)
        return respond({ ok: true, reachable: true, on: true, wan: true, port: selfPort, urls })
      }
      if (seg[0] === 'network' && seg[1] === 'phone' && method === 'POST') {
        if (untrustedRemote) return remoteDenied('Phone access')
        return respond({ ok: true, ...((await body()).on ? phone.start() : phone.stop()) })
      }
      const appWin = seg[0] === 'app' ? await appWindowRoute(seg, method, untrustedRemote) : null
      if (appWin) return respond(appWin)
      if (seg[0] === 'updater' && seg[1] === 'status' && method === 'GET') {
        return respond(updater.getStatus())
      }
      if (seg[0] === 'updater' && seg[1] === 'check' && method === 'POST') {
        return respond(await updater.check())
      }
      if (seg[0] === 'updater' && seg[1] === 'apply' && method === 'POST') {
        // returns at once; the splash polls /api/updater/status for progress
        void updater.apply({ restart: (await body().catch(() => null))?.restart !== false })
        return respond({ ok: true })
      }
      // /api/open-url — open a URL in the system's default browser (desktop app only: a browser tab just window.open()s)
      if (seg[0] === 'open-url' && seg.length === 1 && method === 'POST') {
        const { url: targetUrl } = await body()
        if (!targetUrl) return respond({ ok: false, error: 'missing url' }, 400)
        if (!linkOk(targetUrl)) return respond({ ok: false, error: 'only web and mail links open' }, 400)
        await openExternal(targetUrl)
        return respond({ ok: true, via: 'system' })
      }
      // /api/wallpaper/*
      if (seg[0] === 'wallpaper' && seg[1] === 'library' && method === 'GET') {
        const n = (k, d) => Math.max(0, Math.min(200, Number(url.searchParams.get(k)) || d))
        return respond(
          await wallLibrary.page(Number(url.searchParams.get('offset')) || 0, n('limit', 24) || 24, selfUrl()),
        )
      }
      if (seg[0] === 'wallpaper' && seg[1] === 'cache' && method === 'POST') {
        const { url: remoteUrl } = (await body().catch(() => null)) || {}
        try {
          return respond(await cacheWallpaper(remoteUrl))
        } catch (e) {
          return respond({ ok: false, error: `could not cache it: ${String(e?.message || e)}` })
        }
      }
      if (seg[0] === 'wallpaper' && seg[1] === 'save' && method === 'POST') {
        const { dataUrl, name: wpName } = (await body().catch(() => null)) || {}
        try {
          return respond(await saveCustomWallpaper(dataUrl, wpName))
        } catch (e) {
          return respond({ ok: false, error: `could not save it: ${String(e?.message || e)}` })
        }
      }
      if (seg[0] === 'wallpaper' && seg[1] === 'delete' && method === 'POST')
        return respond(await deleteWallpaper((await body()).url))
      if (seg[0] === 'wallpaper' && seg[1] === 'desktop' && method === 'POST')
        return respond(await wallLibrary.desktop((await body().catch(() => null))?.url, bundledWallpapers))
      // /api/log — the webview's console output forwarded here so it shows up
      // in this terminal too (Electrobun doesn't forward webview console to
      // Bun's stdout on its own — see remote-logger.js on the client side).
      if (seg[0] === 'log' && seg.length === 1 && method === 'POST') {
        const { level, context, args } = await body()
        const lvl = ['error', 'warn', 'info', 'debug', 'trace'].includes(level) ? level : 'info'
        const clientLog = createLogger(`Client${context ? `:${context}` : ''}`)
        try {
          clientLog[lvl](...(Array.isArray(args) ? args : [args]))
        } catch {}
        return respond({ ok: true })
      }
      return respond({ ok: false, error: 'not found' }, 404)
    } catch (e) {
      log.error('API error', url.pathname, e)
      return respond({ ok: false, error: String(e?.message || e) }, 500)
    }
  }

  let server = null
  let attempt = DEFAULT_PORT
  for (let i = 0; i < 100; i++) {
    try {
      server = serve({
        port: attempt,
        // Single-user, local-only desktop app (ARCHITECTURE-TARGET.md §5.1/§5.2) —
        // this now carries every app-logic route (storage, tools, chat), so
        // loopback-only binding actually matters, unlike when it only served
        // wallpapers/chat-stream. Was "0.0.0.0", which exposed all of that to the
        // network with no auth. Opt-in only, via ZOD_WAN=1 — e.g. for pulling the
        // app up on a phone/tablet or another computer on the same network during
        // dev — never the default, since anyone else on that network gets the
        // same unauthenticated access (shell commands, file read/write, browser
        // control, API keys).
        hostname: process.env.ZOD_WAN ? '0.0.0.0' : '127.0.0.1',
        // Bun.serve()'s default idleTimeout is 10s — shorter than the /zod-reload
        // SSE stream's heartbeat interval, so the connection was getting killed
        // by Bun itself before the first heartbeat ever had a chance to fire.
        // 255 is the max Bun allows; the heartbeat below still pings well inside
        // that so the connection also survives any stricter proxy/browser idle
        // timeout in front of it.
        idleTimeout: 255,
        async fetch(req, srv) {
          const url = new URL(req.url)
          const t0 = performance.now()
          // The whole original handler body is wrapped in this IIFE so every one
          // of its early `return`s becomes `res` below, letting us log every
          // request/response (method, path, status, timing) in one place — this
          // is the "print everything the server is doing" ask.
          const res = await (async () => {
            // a web page open in this computer's browser must not be able to drive the app (origin-guard.js)
            const refused = refuse(req.headers, { method: req.method, pathname: url.pathname, search: url.search })
            if (refused) return refused
            // Optional shared password for a hosted copy (ZOD_ACCESS_PASSWORD, user ZOD_ACCESS_USER or "owner"): the browser asks once and sends it with every call.
            // Off unless the variable is set; the app itself still has no accounts.
            if (process.env.ZOD_ACCESS_PASSWORD && url.pathname !== '/api/bootstrap') {
              const want =
                'Basic ' +
                Buffer.from(`${process.env.ZOD_ACCESS_USER || 'owner'}:${process.env.ZOD_ACCESS_PASSWORD}`).toString(
                  'base64',
                )
              const got = req.headers.get('authorization') || ''
              const a = Buffer.from(got),
                b = Buffer.from(want)
              if (a.length !== b.length || !timingSafeEqual(a, b))
                return new Response('sign in', { status: 401, headers: { 'www-authenticate': 'Basic realm="Zod"' } })
            }
            if (url.pathname.startsWith('/zwall/') && (req.method === 'GET' || req.method === 'HEAD')) {
              const name = decodeURIComponent(url.pathname.slice('/zwall/'.length))
              if (!/^[A-Za-z0-9._-]+$/.test(name)) return new Response('bad name', { status: 400 })
              const served = currentName(WALL_CACHE, name) // a setting that still names a file by its old hash finds it
              const fp = join(WALL_CACHE, served)
              if (!existsSync(fp)) return new Response('not found', { status: 404 })
              const ext = served.split('.').pop().toLowerCase()
              const ct = WALL_MIME[ext] || 'application/octet-stream'
              // Bun.file() streams from disk instead of loading the whole file into
              // memory synchronously (readFileSync blocked the event loop on every
              // request, which was especially painful for multi-MB wallpapers) and
              // its Response understands Range headers for partial/resumable fetches.
              const file = Bun.file(fp)
              const headers = {
                'content-type': ct,
                'cache-control': 'public, max-age=86400',
                'accept-ranges': 'bytes',
              }
              const range = req.headers.get('range')
              if (range) {
                const m = /^bytes=(\d*)-(\d*)$/.exec(range)
                const size = file.size
                if (m) {
                  const start = m[1] ? parseInt(m[1], 10) : 0
                  const end = m[2] ? parseInt(m[2], 10) : size - 1
                  if (start < size && end < size && start <= end) {
                    headers['content-range'] = `bytes ${start}-${end}/${size}`
                    headers['content-length'] = String(end - start + 1)
                    return cors(new Response(file.slice(start, end + 1), { status: 206, headers }))
                  }
                }
              }
              return cors(new Response(req.method === 'HEAD' ? null : file, { status: 200, headers }))
            }
            // Bundled (featured) wallpapers + their generated thumbnails. The CEF
            // `views://` scheme won't serve these sub-paths, so we re-host them on
            // the loopback hub — same trusted origin the cached /zwall/ wallpapers
            // already use, so the picker thumbnails and the applied background both
            // resolve. Path-traversal protected.
            if (url.pathname.startsWith('/zwall-asset/') && (req.method === 'GET' || req.method === 'HEAD')) {
              if (!bundledWallpapers) return new Response('not configured', { status: 404 })
              const rel = decodeURIComponent(url.pathname.slice('/zwall-asset/'.length))
              if (!/^[A-Za-z0-9._/-]+$/.test(rel)) return new Response('bad name', { status: 400 })
              const fp = resolve(bundledWallpapers, rel)
              if (!inside(fp, bundledWallpapers) || !existsSync(fp) || statSync(fp).isDirectory()) {
                return new Response('not found', { status: 404 })
              }
              const ext = rel.split('.').pop().toLowerCase()
              const ct = WALL_MIME[ext] || 'application/octet-stream'
              const file = Bun.file(fp)
              return cors(
                new Response(req.method === 'HEAD' ? null : file, {
                  status: 200,
                  headers: { 'content-type': ct, 'cache-control': 'public, max-age=86400' },
                }),
              )
            }
            if (
              url.pathname.startsWith('/flow/') ||
              url.pathname === '/mcp' ||
              (url.pathname === '/' && req.method === 'POST')
            ) {
              const remote = remoteOf(srv, req)
              let fr = await coreRoutes(req, url, remote)
              if (fr) return fr
              await featuresReady
              fr = await (await import('../schedules/server.js')).routinesHttp(req, url, remote)
              if (fr) return fr
            }
            if (url.pathname === '/zod-browser' && req.method === 'GET') {
              const refused = await browserSocketCheck(url, remoteOf(srv, req))
              if (refused) return refused
              if (srv.upgrade(req, { data: { kind: 'browser' } })) return undefined
              return new Response('upgrade failed', { status: 400 })
            }
            if (url.pathname === '/zod-chat' && req.method === 'GET') {
              // Dedicated, low-overhead channel for streaming agent-run events from
              // the Bun engine back to the webview.
              if (srv.upgrade(req, { data: { kind: 'chat' } })) return undefined
              return new Response('upgrade failed', { status: 400 })
            }
            // ── Dev-mode auto-reload (SSE) ────────────────────────────────────────
            if (url.pathname === '/zod-reload' && req.method === 'GET') {
              const stream = new ReadableStream({
                start(controller) {
                  const id = randomBytes(8).toString('hex')
                  reloadClients.set(id, controller)
                  // Nothing flowed over this stream after the one-time "hello"
                  // unless an actual reload fired — an idle SSE connection like
                  // that gets killed by Bun's own idleTimeout (see `serve()` above)
                  // or the browser/OS's, with no clean close, which the client
                  // (dev-browser.mjs's EventSource) sees as
                  // `net::ERR_INCOMPLETE_CHUNKED_ENCODING` and immediately
                  // reconnects, repeating forever. A ": ping" comment line (SSE
                  // comments start with `:` and EventSource ignores them — never
                  // reaches the page's onmessage) every 10s — comfortably inside
                  // any idle timeout likely to sit in front of this — keeps the
                  // connection alive so
                  // this only ever reconnects on an actual server restart/nav.
                  const heartbeat = setInterval(() => {
                    try {
                      controller.enqueue(': ping\n\n')
                    } catch {
                      clearInterval(heartbeat)
                    }
                  }, 10000)
                  req.signal?.addEventListener('abort', () => {
                    clearInterval(heartbeat)
                    reloadClients.delete(id)
                    try {
                      controller.close()
                    } catch {}
                  })
                  // Send initial keepalive
                  controller.enqueue('data: {"type":"hello"}\n\n')
                },
              })
              return cors(
                new Response(stream, {
                  status: 200,
                  headers: {
                    'content-type': 'text/event-stream',
                    'cache-control': 'no-cache',
                    connection: 'keep-alive',
                  },
                }),
              )
            }
            if (url.pathname === '/api/dev-reload' && req.method === 'POST') {
              // Trigger reload for all connected browsers (dev mode only, no auth required)
              const msg = 'data: {"type":"reload"}\n\n'
              for (const [id, ctrl] of reloadClients) {
                try {
                  ctrl.enqueue(msg)
                } catch {
                  reloadClients.delete(id)
                }
              }
              return respond({ ok: true, clients: reloadClients.size })
            }
            if (req.method === 'OPTIONS') return cors(new Response(null, { status: 204 }))
            if (url.pathname === '/api/bootstrap' && req.method === 'GET') {
              // How the browser-mode client learns the server's origin at boot.
              let theme = 'cursor-dark'
              try {
                theme = appSettings().theme || theme
              } catch {}
              // A test server names its own data locations so the e2e suite can prove it is not the person's install before it writes anything.
              // Only exposed when NODE_ENV=test; a real server says nothing about its paths.
              const test =
                process.env.NODE_ENV === 'test'
                  ? {
                      run: process.env.ZOD_TEST_RUN_ID || null,
                      agentDb: process.env.ZOD_AGENT_DB || null,
                      dataDir: process.env.ZOD_DATA_DIR || null,
                    }
                  : undefined
              return respond({
                ok: true,
                theme,
                version,
                unified: '/api/unified',
                remote: remoteOf(srv, req),
                ...(test ? { test } : {}),
              })
            }
            if (url.pathname.startsWith('/api/')) return handleApi(req, url, remoteOf(srv, req))
            // ── Static file serving (browser mode) ──────────────────────────────────
            if (staticDir && req.method === 'GET') {
              let filePath = url.pathname
              if (filePath === '/') filePath = '/index.html'
              // Prevent path traversal
              const safePath = filePath.replace(/\.\./g, '')
              // index.html/head.html reference these two unconditionally, but
              // they're produced only by a real Electrobun desktop launch
              // (electrobun build's view preload, and main.js's writeBootPaint) —
              // never by a plain `bun run build`. Answered here, in the response
              // path itself, rather than by writing a stub file to dist-desktop/
              // once at server startup: a dev rebuild (buildScripts/build.js)
              // deletes and recreates the whole dist-desktop/ directory on every
              // source change, which silently erased a startup-written stub and
              // brought the 404 (and the resulting "Unexpected token '<'" from the
              // SPA fallback) right back without the server process restarting.
              // This has no such state to lose — it's correct on every request.
              if (safePath === '/electrobun-webview-bridge.js' || safePath === '/boot-paint.js') {
                const real = join(staticDir, safePath)
                if (!existsSync(real)) {
                  return cors(
                    new Response('// browser mode: not applicable, no desktop bridge to preload\n', {
                      status: 200,
                      headers: { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' },
                    }),
                  )
                }
              }
              const fullPath = join(staticDir, safePath)
              if (inside(fullPath, staticDir) && existsSync(fullPath) && !statSync(fullPath).isDirectory()) {
                const ext = safePath.split('.').pop().toLowerCase()
                const mimeTypes = {
                  html: 'text/html; charset=utf-8',
                  js: 'application/javascript; charset=utf-8',
                  css: 'text/css; charset=utf-8',
                  json: 'application/json; charset=utf-8',
                  png: 'image/png',
                  jpg: 'image/jpeg',
                  jpeg: 'image/jpeg',
                  gif: 'image/gif',
                  webp: 'image/webp',
                  svg: 'image/svg+xml',
                  ico: 'image/x-icon',
                  woff: 'font/woff',
                  woff2: 'font/woff2',
                  ttf: 'font/ttf',
                  otf: 'font/otf',
                }
                const ct = mimeTypes[ext] || 'application/octet-stream'
                return cors(await staticResponse(req, { path: fullPath, safePath, ext, ct }))
              }
              // SPA fallback: serve index.html for any non-file path (client-side
              // routing) ONLY — a path whose last segment has a "." is a static
              // asset request (a .js/.css/.png/... that genuinely doesn't exist),
              // not a client route, and must 404 honestly. Without this check a
              // missing asset (e.g. a desktop-only script like
              // electrobun-webview-bridge.js that browser mode never produces) came
              // back as index.html with a 200 — the browser then tried to execute
              // that HTML as JS/CSS and failed with a confusing "Unexpected token
              // '<'" instead of a clean, ignorable 404.
              const lastSegment = safePath.split('/').pop() || ''
              if (staticDir && !lastSegment.includes('.')) {
                const indexPath = join(staticDir, 'index.html')
                if (existsSync(indexPath)) {
                  return cors(
                    new Response(Bun.file(indexPath), {
                      status: 200,
                      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
                    }),
                  )
                }
              }
            }
            return respond({ ok: false, error: 'not found' }, 404)
          })()
          // Skip the noisy, high-frequency /zwall* asset GETs (thumbnails/
          // wallpapers, often Range requests) and /api/log POSTs (client→server
          // log forwarding, very high-frequency) so real traffic doesn't get buried.
          if (!url.pathname.startsWith('/zwall') && !(url.pathname === '/api/log' && req.method === 'POST')) {
            const ms = (performance.now() - t0).toFixed(1)
            log.info(
              `${req.method} ${url.pathname}${url.search}`,
              res ? `-> ${res.status}` : '-> (upgraded)',
              `${ms}ms`,
            )
          }
          return res
        },
        websocket: {
          open(ws) {
            if (ws.data?.kind === 'browser') return browserSocket.open(ws)
            if (ws.data?.kind === 'chat') {
              chatClients.add(ws)
              allChatSockets.add(ws)
              log.info(`chat WS connected (${chatClients.size} connected)`)
            }
          },
          message(ws, data) {
            if (ws.data?.kind === 'browser') browserSocket.message(ws, data)
            // chat is one-directional (engine -> webview): its client frames are ignored
          },
          close(ws) {
            if (ws.data?.kind === 'browser') return browserSocket.close(ws)
            if (ws.data?.kind === 'chat') {
              chatClients.delete(ws)
              allChatSockets.delete(ws)
              log.info(`chat WS disconnected (${chatClients.size} connected)`)
            }
          },
        },
      })
      break
    } catch (err) {
      if (err?.code === 'EADDRINUSE') {
        console.warn(`[desktop] local hub: port ${attempt} in use, trying next port...`)
        attempt++
        continue
      }
      throw err
    }
  }

  selfPort = server.port
  // server.hostname reflects what actually got bound — selfUrl() is
  // hardcoded to 127.0.0.1 for other internal self-referencing uses (see its
  // own comment), which would print a misleading "127.0.0.1" here even when
  // ZOD_WAN actually bound to 0.0.0.0.
  const url = `http://${server.hostname}:${selfPort}`
  if (process.env.ZOD_WAN) {
  } else {
  }

  // Periodic resource snapshot — the app has no dashboard, so this is the
  // only way to actually SEE a leak (a process quietly holding more chat/ext
  // sockets or child processes than it should) happening in real time
  // instead of noticing it 20 minutes later as "the app got slow." Cheap
  // enough (one log line) to just always run.
  const healthTimer = setInterval(
    () => {
      const mem = process.memoryUsage()
      log.info('health', {
        rssMB: Math.round(mem.rss / 1024 / 1024),
        heapUsedMB: Math.round(mem.heapUsed / 1024 / 1024),
        chatClients: chatClients.size,
      })
    },
    5 * 60 * 1000,
  )
  healthTimer.unref?.()

  // Boot the first pool worker at server start so the FIRST chat of a session
  // pops a live thread instead of paying the ~270ms module-graph import on
  // the critical path (the run's own worker spawn used to land inside the
  // /api/chat request). Everything it needs is defined above by now.
  // this server's own address, for code that reaches the app's routes from a worker thread
  process.env.ZOD_SELF_URL = url
  warmChatWorker()

  return {
    url,
    port: server.port,
    // Stream an agent-run event to every connected webview so it renders the
    // same live run. (Also used internally by chatStart/cron runs.)
    broadcastChat,
    // Starting and stopping a chat from inside the server, on the same path the window's composer takes: the run is
    // registered in activeChats, so "run already active" is the guard against a second one and Stop reaches it. Used by
    // the self-message module to answer a line a chat left itself while nothing was running there.
    startChat: (params, authority) =>
      chatStart(params, authority || createRunAuthority({ source: 'self', attended: false })),
    stopChat: chatStop,
    ...chatRegistry(activeChats, markActive, markIdle), // which chats are answered, and the claim a resumed run takes
    // hostCall surface for callers that invoke runChat() directly, off the
    // /api/chat path — currently just scheduler.js's cron runs. No worker
    // boundary there either, so this is the same direct-call shape chatStart's
    // main-thread fallback uses.
    hostCall: (call, payload, runId) => hostHandler(call, payload, runId),
    stop() {
      phone.stop()
      clearInterval(healthTimer)
      stopGitAutoSync()
      try {
        server?.stop(true)
      } catch {}
    },
  }
}
