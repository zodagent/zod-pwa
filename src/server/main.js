// Zod Agent — Electrobun main process (Bun runtime, full OS access).
//
// Per ARCHITECTURE-TARGET.md: the Bun process is a real server (local-hub.js)
// that owns 100% of application logic behind HTTP + WebSocket. This file's
// job is now just: start that server, create the native window, and keep the
// two OS-only concerns (window-bounds persistence, native updater install)
// that genuinely need direct access to the BrowserWindow/OS — everything else
// that used to be a `BrowserView.defineRPC` handler here has moved into
// local-hub.js as a real /api/* route.
//
// The window still loads the BUNDLED web app (views://) — that part of the
// build/packaging pipeline is unchanged — but the bundled page itself now
// talks to the local-hub.js server over HTTP+WS for all app logic, not RPC.
// The ONE RPC call kept below (`hubInfo`) exists only so the bundled page can
// discover this server's dynamically-chosen port before it has any other way
// to reach it — see electrobun-webview-bridge.js.

import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BrowserView, BrowserWindow, Utils } from 'electrobun/bun'
import { defaultDataDir, statePath } from './core/data-root.js'
import { readJson, writeJson } from './core/files.js'
import { createLogger } from './core/logger.js'
import { relaunch } from './desktop/content-updater.js'
import { getScreenWorkArea } from './desktop/os.js'
import { acquireInstance } from './desktop/single-instance.js'
import { startTray } from './desktop/tray.js'
import { startUninstall, uninstallPlan } from './desktop/uninstall.js'
import { clampToArea, MIN_HEIGHT, MIN_WIDTH } from './desktop/window-bounds.js'
import { windowControls } from './hub/app-window.js'
import { writeBootPaint } from './hub/boot-paint.js'
import { startLocalHub } from './hub/local-hub.js'
import { appMode, servesWeb } from './hub/mode.js'
import { WINDOW_TOKEN } from './hub/origin-guard.js'
import { startScheduler } from './runs/scheduler.js'

const log = createLogger('Main')

const STORAGE_DIR = defaultDataDir()
mkdirSync(STORAGE_DIR, { recursive: true })

// One Zod at a time on this data: a second start brings the first forward and ends (desktop/single-instance.js)
// shell.js already took the lock; a run that did not start through it (the web server's tests, `bun src/server/main.js`) takes it here
const instance =
  globalThis.__zodInstance !== undefined
    ? globalThis.__zodInstance
    : process.env.ZOD_ALLOW_MULTI
      ? null
      : acquireInstance(STORAGE_DIR)
if (instance && !instance.first) {
  log.info('Zod is already running: bringing it forward')
  process.exit(0)
}

// Running downloaded content (shell.js): the window loads that content's UI from the local server, because the shell's own views:// files are
// the old UI. Otherwise it loads the bundled one.
const CONTENT = globalThis.__zodContent || null
const BUNDLED = 'views://mainview/index.html'

// This file's own directory (src/server) — a reliable anchor for the repo
// root regardless of how/where the bun process itself was invoked from.
const THIS_DIR = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(THIS_DIR, '..', '..')

// Every place electrobun (or our own dev tooling — see
// buildScripts/lib/sync-views.mjs) actually puts the built `views://mainview`
// content, tried in order:
//   1. Packaged build: walk up from process.execPath (which sits at
//      .../Resources/app/bun there) looking for a views/mainview sibling.
//   2. Dev "flat files" mode: `bunx electrobun run` serves straight from the
//      repo's own app/mainview or app/views/mainview — but here
//      process.execPath is just the ambient system `bun` binary, nowhere
//      near the repo, so (1) never finds it. Anchor on REPO_ROOT instead.
function bundledCandidates(sub) {
  const candidates = []
  // The bundle's own layout is the same on every system: Resources/app/bun/index.js beside Resources/app/views/mainview. Anchor on
  // this file first. (The bun EXECUTABLE is not a safe anchor: it is bin/bun.exe on Windows, Contents/MacOS/bun on macOS and elsewhere
  // on Linux, so walking up from it found the views only on Linux and left Windows and macOS without wallpapers or the bundled app.)
  candidates.push(join(THIS_DIR, '..', 'views', 'mainview', sub))
  let dir = process.execPath
  for (let i = 0; i < 10; i++) {
    dir = join(dir, '..')
    candidates.push(join(dir, 'views', 'mainview', sub))
  }
  candidates.push(join(REPO_ROOT, 'app', 'views', 'mainview', sub))
  candidates.push(join(REPO_ROOT, 'app', 'mainview', sub))
  return candidates
}

// The running version comes from the bundled version.json (written by the build)
// so the auto-updater compares against exactly what shipped.
function readBundledVersion() {
  for (const p of bundledCandidates('version.json')) {
    try {
      if (existsSync(p)) return JSON.parse(readFileSync(p, 'utf-8')).version || '0.0.0'
    } catch {}
  }
  return '0.0.0'
}
// Locate the bundled wallpapers folder inside the installed app bundle. The
// webview is served from a custom `views://` scheme that (on CEF/Linux) does
// not expose arbitrary sub-paths like wallpapers/thumbs/…, so those images
// 404 and every wallpaper thumbnail and the applied background silently fail.
// We instead serve them over the loopback hub (same mechanism as cached
// /zwall/ wallpapers, which already works in CEF) via /zwall-asset/.
function findBundledDir(sub) {
  for (const p of bundledCandidates(sub)) {
    if (existsSync(p)) return p
  }
  return null
}
const BUNDLED_WALLPAPERS = findBundledDir('wallpapers')
const APP_VERSION = readBundledVersion()

// ── Mode: desktop | web | both (src/server/hub/mode.js) ─────────────────────────────────────────────────────────
// This entrypoint is the desktop app, so it defaults to `desktop` (a window only). ZOD_MODE=both additionally serves
// the built SPA from the same hub, so the running app is also reachable in a browser at http://127.0.0.1:<port> — and
// from other devices when ZOD_WAN=1 bound the server to 0.0.0.0 (local-hub.js).
const MODE = appMode('desktop')
// The UI is also served to this computer's browser (the top bar's "Open in browser"), except on a server opened to the network, which opts in with ZOD_MODE.
const SERVE_WEB = servesWeb(MODE) || !!CONTENT || !process.env.ZOD_WAN
// In the packaged app dist-desktop/ is copied to views/mainview/ (electrobun.config.ts); in dev it is dist-desktop/.
const WEB_DIST = SERVE_WEB ? findBundledDir('') || join(REPO_ROOT, 'dist-desktop') : null

// ── App server: owns storage, tools, chat/agent runs, updater, wallpaper
// caching — everything behind /api/* + /zod-chat. See local-hub.js.
const hub = startLocalHub({
  name: 'Zod Desktop',
  version: APP_VERSION,
  bundledWallpapers: BUNDLED_WALLPAPERS,
  staticDir: WEB_DIST,
})
if (SERVE_WEB) log.info(`mode "${MODE}": the web UI is served at ${hub.url} (${WEB_DIST})`)

// ── Min/max/restore (frameless window) ──────────────────────────────────────
// Electrobun's native maximize() is unreliable on Linux frameless (GTK) windows,
// so we drive the bounds ourselves: maximize = setFrame() to the screen work
// area (probed via getScreenWorkArea); restore = setFrame() back to the saved
// pre-maximize bounds. The framework maximize() is used only as a fallback when
// no screen geometry is available (e.g. Wayland). We track the state locally so
// winIsMaximized() is accurate regardless of WM quirks.
let _maxSaved = null
let _isMax = false

function currentFrame() {
  try {
    return mainWindow.getFrame()
  } catch {
    return mainWindow.frame
  }
}

// The WM can maximize the window without going through winMaximize (e.g. the
// compositor's own shortcut), so the tracked flag alone is not the truth.
function nativeMaximized() {
  try {
    return !!mainWindow.isMaximized()
  } catch {
    return false
  }
}

async function doMaximize() {
  if (_isMax) return { ok: true, maximized: true }
  try {
    _maxSaved = currentFrame()
  } catch {}
  let area = null
  try {
    area = await getScreenWorkArea()
  } catch {}
  if (area && area.width > 0 && area.height > 0) {
    mainWindow.setFrame(area.x, area.y, area.width, area.height)
  } else {
    // No geometry (Wayland, etc.) — rely on the WM.
    mainWindow.maximize()
  }
  _isMax = true
  return { ok: true, maximized: true }
}

function doRestore() {
  const native = nativeMaximized()
  if (!_isMax && !native) return { ok: true, maximized: false }
  if (native) {
    try {
      mainWindow.unmaximize()
    } catch {}
  } else if (_maxSaved && typeof _maxSaved.width === 'number') {
    mainWindow.setFrame(_maxSaved.x, _maxSaved.y, _maxSaved.width, _maxSaved.height)
  }
  _isMax = false
  return { ok: true, maximized: false }
}

// ── Minimal RPC: ONLY the bootstrap handshake ───────────────────────────────
// The bundled page needs to learn hub.url before it can make its first HTTP
// call. This is the one thing RPC is still used for — see the file header
// and electrobun-webview-bridge.js.
// the system tray (desktop/tray.js), once the window exists; while it is there the close button hides the window
let tray = null
// The same app in the browser (the top bar's "Open in browser", and the tray's): the browser opens on the local server and, from the window, the
// window goes to the tray (or is minimized where there is none).
function openInBrowser({ hideWindow = false } = {}) {
  if (!SERVE_WEB) return { ok: false, error: 'The browser version is off on this server.' }
  Utils.openExternal(hub.url)
  if (hideWindow && !(tray?.ok && tray.hideInstead())) mainWindow.minimize()
  return { ok: true, url: hub.url }
}
const rpc = BrowserView.defineRPC({
  maxRequestTime: 6e5,
  handlers: {
    requests: {
      hubInfo: () => JSON.stringify({ ok: true, url: hub.url, token: WINDOW_TOKEN, tray: !!tray?.ok }),
      openInBrowser: () => openInBrowser({ hideWindow: true }),
      winMinimize: () => {
        mainWindow.minimize()
        return { ok: true }
      },
      winMaximize: () => doMaximize(),
      winUnmaximize: () => doRestore(),
      winToggleMaximize: () => {
        if (_isMax) return doRestore()
        return doMaximize()
      },
      winClose: () => {
        if (tray?.ok && tray.hideInstead()) return { ok: true, hidden: true }
        mainWindow.close()
        return { ok: true }
      },
      winIsMaximized: () => ({ maximized: _isMax || nativeMaximized() }),
      winGetPosition: () => {
        const p = mainWindow.getPosition()
        return { x: p.x, y: p.y }
      },
      winSetPosition: ({ x, y }) => {
        mainWindow.setPosition(Math.round(x), Math.round(y))
        return { ok: true }
      },
      winGetFrame: () => currentFrame(),
      // Frameless windows have no native resize edges (GTK/Win32 draw none when
      // the titlebar is hidden), so the window's own resize handles drive this.
      winSetFrame: ({ x, y, width, height }) => {
        const w = Math.max(MIN_WIDTH, Math.round(width))
        const h = Math.max(MIN_HEIGHT, Math.round(height))
        // A maximized window ignores setFrame until the state is dropped.
        if (nativeMaximized()) {
          try {
            mainWindow.unmaximize()
          } catch {}
        }
        mainWindow.setFrame(Math.round(x), Math.round(y), w, h)
        // A manual resize means the window is no longer the maximized frame.
        _isMax = false
        return { ok: true, frame: { x: Math.round(x), y: Math.round(y), width: w, height: h } }
      },
    },
    messages: {},
  },
})

// ── Restore saved window bounds ───────────────────────────────────────────────
const DEFAULT_BOUNDS = { width: 1280, height: 860, x: 120, y: 80 }
// The smallest window (desktop/window-bounds.js) is a phone's size: the resize handles clamp to it so a fast drag cannot collapse the window.
let savedBounds = DEFAULT_BOUNDS
// The app opens maximized unless the person last left it restored (window-bounds.json keeps that choice and the restored size beside it)
let startMaximized = true
try {
  const parsed = readJson(statePath('window-bounds.json'), null)
  if (parsed && typeof parsed.width === 'number' && typeof parsed.height === 'number') {
    savedBounds = { ...DEFAULT_BOUNDS, ...parsed }
    startMaximized = parsed.maximized !== false
    log.info('Restored window bounds:', savedBounds)
  }
} catch (e) {
  log.warn('Failed to restore window bounds:', e)
}

// Write the splash screen's pre-paint --wallpaper/--panel-* values fresh,
// using this launch's actual hub URL — see boot-paint.js for why this can't
// just rely on the webview's own localStorage cache.
writeBootPaint(hub.url)

const mainWindow = new BrowserWindow({
  title: 'Zod Agent',
  url: CONTENT ? `${hub.url}/` : BUNDLED,
  rpc,
  titleBarStyle: 'hidden',
  frame: {
    width: savedBounds.width,
    height: savedBounds.height,
    x: savedBounds.x,
    y: savedBounds.y,
  },
})

// Open maximized by default (the work area, so the taskbar stays); otherwise the saved size, moved onto a screen that is there now
if (startMaximized) {
  doMaximize().catch((e) => log.warn('could not maximize at start', { error: String(e?.message || e) }))
} else {
  getScreenWorkArea()
    .then((area) => {
      const f = clampToArea(savedBounds, area)
      if (
        f.x !== savedBounds.x ||
        f.y !== savedBounds.y ||
        f.width !== savedBounds.width ||
        f.height !== savedBounds.height
      ) {
        mainWindow.setFrame(f.x, f.y, f.width, f.height)
        _normalBounds = f
      }
    })
    .catch(() => {})
}

// The tray icon and its menu. "Check for updates" asks the updater now; the in-app update card shows what it found.
try {
  tray = startTray({
    window: mainWindow,
    version: APP_VERSION,
    openInBrowser: () => openInBrowser(),
    uninstall: uninstallPlan() ? () => startUninstall(uninstallPlan()) : null, // the uninstaller asks first, then stops this program
    checkForUpdates: async () => {
      await fetch(`${hub.url}/api/updater/check`, { method: 'POST', headers: { 'x-zod-window': WINDOW_TOKEN } })
      tray?.show?.()
    },
  })
} catch (e) {
  log.warn('tray failed', { error: String(e?.message || e) })
}

// the browser page's "Open in app" (hub/app-window.js): the window comes back from the tray, wherever it is
// the quick menu's Refresh: the whole app starts again (server and window), from its launcher
windowControls.restart = () => relaunch()
windowControls.show = () => {
  if (tray?.ok) return tray.show()
  mainWindow.unminimize?.()
  mainWindow.show?.()
  mainWindow.focus?.()
}

instance?.onShow(() => {
  try {
    mainWindow.unminimize?.()
    mainWindow.show?.()
    mainWindow.focus?.()
  } catch {}
})

// `bun run dev`'s watcher (buildScripts/dev-desktop.mjs) intercepts Shift+I to
// trigger its own rebuild/restart, so the WebKit inspector shortcut never
// reaches the webview. Open DevTools automatically instead — gated on
// ZOD_DEVTOOLS so packaged/production launches never pop it.
if (process.env.ZOD_DEVTOOLS === '1') {
  mainWindow.webview.openDevTools()
}

// ── Auto-save window bounds (polling + event-based) ────────────────────────────
// This is native-side only — no client involvement, no RPC/HTTP round-trip
// needed, since main.js already owns `mainWindow` directly. The old client-side
// `saveWindowBounds` RPC call (triggered on the webview's own resize event) is
// gone; this poller is the only mechanism now, same as it always was for the
// "Electrobun may not emit resize/move events" case below.
let _lastBoundsStr = ''
// the size and place the window has when it is not maximized: what a restore (and the next start's restore) goes back to
let _normalBounds = {
  width: savedBounds.width,
  height: savedBounds.height,
  x: savedBounds.x,
  y: savedBounds.y,
}
function saveCurrentBounds() {
  try {
    const maximized = _isMax || nativeMaximized()
    let b = null
    if (typeof mainWindow.getBounds === 'function') {
      b = mainWindow.getBounds()
    } else if (mainWindow.frame) {
      b = mainWindow.frame
    }
    if (!b) return
    if (!maximized) {
      _normalBounds = {
        width: Math.round(b.width || DEFAULT_BOUNDS.width),
        height: Math.round(b.height || DEFAULT_BOUNDS.height),
        x: Math.round(b.x ?? DEFAULT_BOUNDS.x),
        y: Math.round(b.y ?? DEFAULT_BOUNDS.y),
      }
    }
    const bounds = { ..._normalBounds, maximized }
    const str = JSON.stringify(bounds)
    if (str !== _lastBoundsStr) {
      _lastBoundsStr = str
      writeJson(statePath('window-bounds.json'), bounds)
    }
  } catch (e) {
    log.warn('Failed to save window bounds:', e)
  }
}
setInterval(saveCurrentBounds, 3000)
try {
  if (typeof mainWindow.on === 'function') {
    mainWindow.on('resize', saveCurrentBounds)
    mainWindow.on('move', saveCurrentBounds)
  }
} catch {}

// Scheduling runs in Bun (no service worker). The webview(s) receive the run
// results over /zod-chat.
startScheduler({ hubServer: hub })
// content that has run for a while is "booted": a start that never gets here twice is given up on (desktop/content.js)
if (CONTENT) setTimeout(() => CONTENT.markBooted(), 10_000).unref?.()

export { hub, mainWindow, rpc }
