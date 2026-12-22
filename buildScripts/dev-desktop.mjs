// Dev desktop watcher — rebuilds the SPA and restarts the Electrobu dev app on
// source changes, so the desktop app auto-reloads while you edit.
//
//   bun run dev:desktop
//
// Why restart instead of relying on Electrobu hot-reload: Electrobu's dev build
// ("Loading app code from flat files") serves assets from disk but does NOT
// inject a webview live-reload, so rebuilding alone never updates the running
// window. Restarting the app process is the reliable auto-reload. A single
// watcher instance is enforced and concurrent rebuilds are serialized so we
// never stack app instances or race electrobun's copy step.

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, watch } from 'node:fs'
import { join } from 'node:path'
import { applyLinuxEnv } from './lib/linux-env.js'
import { ROOT } from './lib/paths.js'

const IS_WIN = process.platform === 'win32'
const IGNORE = /(^|[/])(node_modules|dist-desktop|build|artifacts|\.git)([/]|$)/

// Pulls the latest code from GitHub for a repo (and its sibling extension, if
// present) before the dev app starts, so a plain `bun run dev` always launches
// whatever is current on the remote.
function gitSync(cwd, label) {
  if (!existsSync(join(cwd, '.git'))) return
  try {
    console.log(`\n[dev:desktop] syncing ${label} with GitHub…`)
    const fetch = spawnSync('git', ['fetch', '--all', '--prune'], { cwd, stdio: 'inherit' })
    if (fetch.status !== 0) {
      console.warn(`[dev:desktop] git fetch failed for ${label} — using local code.`)
      return
    }
    // Prefer a fast-forward; fall back to a rebase (autostashing local edits) so
    // an unclean tree doesn't hard-abort the dev run.
    let pull = spawnSync('git', ['pull', '--ff-only'], { cwd, stdio: 'inherit' })
    if (pull.status !== 0) {
      pull = spawnSync('git', ['pull', '--rebase', '--autostash'], { cwd, stdio: 'inherit' })
    }
    if (pull.status !== 0) {
      console.warn(`[dev:desktop] git pull failed for ${label} — using local code.`)
      return
    }
    console.log(`[dev:desktop] ${label} synced.`)
  } catch (err) {
    console.warn(`[dev:desktop] git sync error for ${label}: ${err.message}`)
  }
}

function syncRepos() {
  gitSync(ROOT, 'zodagent')
}

const WATCH_DIRS = [join(ROOT, 'src')]
const WATCH_FILES = [join(ROOT, 'electrobun.config.ts')]

let app = null
let shuttingDown = false
let building = false
let pending = false
let starting = false
let restartCount = 0
const MAX_RESTARTS = 5

function run(cmd, args) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { stdio: 'inherit', cwd: ROOT })
    p.on('exit', (code) => resolve(code ?? 0))
  })
}

async function killApp() {
  // Kill any running dev app by its launcher identifier.
  //   Windows: launcher.exe
  //   macOS   : "ZodAgent-dev.app" bundle
  //   Linux   : "ZodAgent-dev" directory
  //
  // SIGTERM first, THEN SIGKILL after a grace period: the webview (CEF/
  // WebKitGTK) only flushes localStorage to disk on a clean shutdown. A bare
  // SIGKILL — which this used to send immediately — tears the process down
  // before that flush runs, so any localStorage write from just before a
  // restart (e.g. the wallpaper/opacity anti-flash cache in settings.js) is
  // silently lost, and the NEXT launch falls back to the hardcoded splash
  // defaults even though the setting was saved correctly. Confirmed by
  // writing a marker key and diffing survival across a SIGKILL-only vs.
  // SIGTERM+wait restart.
  if (IS_WIN) {
    try {
      spawnSync('taskkill', ['/IM', 'launcher.exe'], { stdio: 'ignore' })
    } catch {}
    await sleep(800)
    try {
      spawnSync('taskkill', ['/IM', 'launcher.exe', '/F'], { stdio: 'ignore' })
    } catch {}
  } else {
    for (const pat of ['ZodAgent-dev', 'Agent-dev.app']) {
      try {
        spawnSync('pkill', ['-f', pat], { stdio: 'ignore' })
      } catch {}
    }
    await sleep(800)
    for (const pat of ['ZodAgent-dev', 'Agent-dev.app']) {
      try {
        spawnSync('pkill', ['-9', '-f', pat], { stdio: 'ignore' })
      } catch {}
    }
  }
  // Kill any electrobun run processes that might be lingering
  try {
    spawnSync('pkill', ['-9', '-f', 'electrobun.*run'], { stdio: 'ignore' })
  } catch {}
  // Explicitly free the listeners so an orphaned process can't leave port 8790
  // (local hub) or 50000 (launcher) busy.
  freePort(Number(process.env.ZOD_HUB_PORT || 8790))
  freePort(50000)
  if (app) {
    try {
      app.kill('SIGKILL')
    } catch {}
    app = null
  }
}

function freePort(port) {
  if (!port) return
  if (IS_WIN) {
    // netstat -ano lists listening PIDs; parse the line for our port.
    try {
      const out = spawnSync('netstat', ['-ano'], { stdio: ['ignore', 'pipe', 'ignore'] }).stdout?.toString() || ''
      const re = new RegExp(`:${port}\\s+\\S+\\s+\\S+\\s+(\\d+)\\s+LISTENING`, 'm')
      const m = out.match(re)
      if (m) spawnSync('taskkill', ['/PID', m[1], '/F'], { stdio: 'ignore' })
    } catch {}
  } else {
    // Prefer lsof (lists PIDs owning a TCP listener), fall back to fuser.
    try {
      const lsof = spawnSync('lsof', ['-ti', `tcp:${port}`], { stdio: ['ignore', 'pipe', 'ignore'] })
      const pids = (lsof.stdout?.toString() || '').split(/\s+/).filter(Boolean)
      for (const pid of pids) {
        try {
          spawn('kill', ['-9', pid])
        } catch {}
      }
      if (pids.length === 0) {
        try {
          spawn('fuser', ['-k', `${port}/tcp`])
        } catch {}
      }
    } catch {
      try {
        spawn('fuser', ['-k', `${port}/tcp`])
      } catch {}
    }
  }
}

function startApp() {
  // Prevent multiple simultaneous app starts
  if (starting) {
    console.log('[dev:desktop] startApp already in progress — skipping.')
    return
  }
  starting = true

  // On Linux, force WebKit's software rasterizer + disable JIT so the webview
  // always paints (see lib/linux-env.js for why).
  // ZOD_DEVTOOLS tells main.js to auto-open the inspector — this watcher's own
  // Shift+I hotkey (rebuild/restart) shadows the browser's DevTools shortcut,
  // so there's no other way to reach it while `bun run dev` is running.
  const appEnv = applyLinuxEnv({ ...process.env, ZOD_DEVTOOLS: '1' })
  app = spawn('bunx', ['electrobun', 'run'], { stdio: 'inherit', cwd: ROOT, env: appEnv })
  app.on('exit', (code) => {
    app = null
    starting = false
    if (code && code !== 0 && !shuttingDown) {
      restartCount++
      if (restartCount >= MAX_RESTARTS) {
        console.error(`[dev:desktop] app crashed ${MAX_RESTARTS} times — stopping auto-restart.`)
        return
      }
      console.log(`[dev:desktop] app exited (${code}) — restarting (${restartCount}/${MAX_RESTARTS})…`)
      startApp()
    } else {
      restartCount = 0
    }
  })
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

async function rebuildAndRestart() {
  if (building) {
    pending = true
    return
  }
  building = true
  console.log('\n[dev:desktop] change detected — rebuilding…')
  const code = await run('bun', ['run', 'build'])
  if (code !== 0) {
    console.log('[dev:desktop] build failed — keeping the current app running.')
    building = false
    if (pending) {
      pending = false
      void rebuildAndRestart()
    }
    return
  }
  await run('bunx', ['electrobun', 'build'])
  console.log('[dev:desktop] rebuilt — restarting app to load changes.')
  await killApp()
  // Wait for processes to fully terminate and ports to be released
  await sleep(3000)
  restartCount = 0
  startApp()
  building = false
  if (pending) {
    pending = false
    void rebuildAndRestart()
  }
}

function debounce(fn, ms) {
  let t
  return (...args) => {
    clearTimeout(t)
    t = setTimeout(() => fn(...args), ms)
  }
}

async function main() {
  // Pull latest from GitHub (app + sibling extension) before anything else, so
  // `bun run dev` always launches current remote code.
  syncRepos()

  // Kill any prior dev app instance so watchers don't stack.
  await killApp()

  // Build the SPA + native bundle once BEFORE launching, so the dev flat-files
  // (app/mainview) and the native bundle exist when electrobun serves the view.
  // Without this, a fresh `bun run dev` (or one after `bun run clean`) launches
  // the app before any build and electrobun fails with
  // "File not found: mainview/index.html".
  console.log('[dev:desktop] building before first launch…')
  const code = await run('bun', ['run', 'build'])
  if (code !== 0) {
    console.error('[dev:desktop] initial build failed — aborting.')
    process.exit(1)
  }
  await run('bunx', ['electrobun', 'build'])

  startApp()

  const onChange = debounce(() => {
    if (!building) void rebuildAndRestart()
  }, 500)

  for (const dir of WATCH_DIRS) {
    try {
      watch(dir, { recursive: true }, (_ev, file) => {
        if (!file || IGNORE.test(String(file))) return
        onChange()
      })
    } catch (err) {
      console.warn(`[dev:desktop] could not watch ${dir}: ${err.message}`)
    }
  }

  for (const file of WATCH_FILES) {
    try {
      watch(file, () => onChange())
    } catch (err) {
      console.warn(`[dev:desktop] could not watch ${file}: ${err.message}`)
    }
  }

  process.on('SIGINT', async () => {
    shuttingDown = true
    await killApp()
    process.exit(0)
  })

  console.log('[dev:desktop] watching for changes (Ctrl+C to stop)…')
}

void main()
