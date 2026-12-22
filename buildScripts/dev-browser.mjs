// Dev browser watcher — rebuilds the SPA and triggers live-reload in
// connected browsers on source changes.
//
//   bun run dev:browser
//
// Starts the browser server, watches src/ for changes, rebuilds the SPA,
// then POSTs to /api/dev-reload which broadcasts an SSE event to all
// connected browsers causing them to reload.

import { spawn } from 'node:child_process'
import { existsSync, readFileSync, watch, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from './lib/paths.js'

const _IS_WIN = process.platform === 'win32'
const IGNORE = /(^|[/])(node_modules|dist-desktop|build|artifacts|\.git)([/]|$)/

const WATCH_DIRS = [join(ROOT, 'src')]
// Anything under these dirs is loaded into the running Bun server's module
// registry at startup — a change there needs the server PROCESS restarted,
// not just a client rebuild + browser reload. Everything else under src/
// (src/client, …) only affects the built SPA bundle the browser reload
// already picks up. `file` from fs.watch(join(ROOT,"src"), {recursive:true})
// is relative to that watched dir, e.g. "server/session-engine.js" or
// "shared/stores/settings.js" — no leading "src/".
const SERVER_CODE = /^(server|shared)[/]/

let server = null
let building = false
let pending = false
let pendingServerRestart = false
let shuttingDown = false
let intentionalRestart = false

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

function run(cmd, args) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { stdio: 'inherit', cwd: ROOT })
    p.on('exit', (code) => resolve(code ?? 0))
  })
}

function debounce(fn, ms) {
  let t
  return (...args) => {
    clearTimeout(t)
    t = setTimeout(() => fn(...args), ms)
  }
}

// Inject the auto-reload listener script into dist-desktop/index.html
function injectReloadScript() {
  const indexPath = join(ROOT, 'dist-desktop', 'index.html')
  if (!existsSync(indexPath)) return
  let html = readFileSync(indexPath, 'utf-8')
  // Remove old reload script if present
  html = html.replace(/<script>\/\* zod-dev-reload \*\/[\s\S]*?<\/script>\n?/, '')
  // Inject new one before </body>
  const reloadScript = `<script>/* zod-dev-reload */
(function() {
  var es = new EventSource("/zod-reload");
  es.onmessage = function(e) {
    try {
      var d = JSON.parse(e.data);
      if (d.type === "reload") {
        console.log("[dev] reload triggered");
        // Flush any pending debounced session/settings write (see
        // bootstrap.js's window.__zodFlushBeforeReload) before navigating —
        // location.reload() gives no guarantee an in-flight storage RPC
        // finishes first, so a message that had just finished streaming when
        // this event arrived was silently lost on almost every dev rebuild.
        // 1500ms safety cap so a hung/missing flush can't wedge live-reload.
        var flush = (window.__zodFlushBeforeReload && window.__zodFlushBeforeReload()) || Promise.resolve();
        Promise.race([flush, new Promise(function(r) { setTimeout(r, 1500); })]).then(function() { location.reload(); });
      }
    } catch {}
  };
  es.onerror = function() { setTimeout(function() { es.close(); es = new EventSource("/zod-reload"); }, 2000); };
})();
</script>`
  html = html.replace('</body>', `${reloadScript}\n</body>`)
  writeFileSync(indexPath, html)
}

// Restart the server process and wait for it to be back up (polls
// /api/bootstrap instead of a fixed sleep, so a slow start never races the
// dev-reload ping that follows). Resolves once the new process is serving
// or after a 10s cap, whichever comes first.
async function restartServer() {
  console.log('[dev:browser] server code changed — restarting server process...')
  if (server) {
    const old = server
    intentionalRestart = true
    const exited = new Promise((r) => old.once('exit', r))
    old.kill('SIGTERM')
    await exited
    intentionalRestart = false
  }
  startServer()
  const port = process.env.ZOD_HUB_PORT || 8790
  const deadline = Date.now() + 10000
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/bootstrap`)
      if (res.ok) {
        console.log('[dev:browser] server back up.')
        return
      }
    } catch {}
    await sleep(200)
  }
  console.log('[dev:browser] server restart: gave up waiting for /api/bootstrap after 10s (may still be starting).')
}

async function rebuild() {
  if (building) {
    pending = true
    return
  }
  building = true
  const restartingServer = pendingServerRestart
  pendingServerRestart = false
  console.log('\n[dev:browser] change detected — rebuilding...')
  const code = await run('bun', ['run', 'build'])
  if (code !== 0) {
    console.log('[dev:browser] build failed — keeping current server running.')
    building = false
    if (pending) {
      pending = false
      void rebuild()
    }
    return
  }
  injectReloadScript()
  // Server-side code (src/server, src/shared) is loaded into the running
  // Bun process's module registry at startup — a client rebuild + browser
  // reload alone does NOT pick up those changes, since nothing re-imports
  // them. Restart the server process itself before telling browsers to
  // reload, so the reloaded page actually talks to the new code.
  if (restartingServer) {
    await restartServer()
  }
  console.log('[dev:browser] rebuilt — triggering browser reload...')
  try {
    const port = process.env.ZOD_HUB_PORT || 8790
    await fetch(`http://127.0.0.1:${port}/api/dev-reload`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })
  } catch (_e) {
    // Server might not be ready yet — that's fine
  }
  building = false
  if (pending) {
    pending = false
    void rebuild()
  }
}

function startServer() {
  server = spawn('bun', ['run', 'src/server/browser-server.js'], {
    stdio: 'inherit',
    cwd: ROOT,
    // marks the server as run by this dev watcher: it can restart itself (updater "Restart to finish updating") by exiting and being started again
    env: { ...process.env, ZOD_DEV_BROWSER: '1' },
  })
  server.on('exit', (code) => {
    server = null
    if (!shuttingDown && !intentionalRestart) {
      console.log(`[dev:browser] server exited (${code}) — restarting...`)
      startServer()
    }
  })
}

async function main() {
  console.log('[dev:browser] building before first launch...')
  const code = await run('bun', ['run', 'build'])
  if (code !== 0) {
    console.error('[dev:browser] initial build failed — aborting.')
    process.exit(1)
  }
  injectReloadScript()
  startServer()
  // Wait for server to start
  await sleep(1500)

  const onChange = debounce(() => {
    if (!building) void rebuild()
  }, 500)

  for (const dir of WATCH_DIRS) {
    try {
      watch(dir, { recursive: true }, (_ev, file) => {
        if (!file || IGNORE.test(String(file))) return
        if (SERVER_CODE.test(String(file).replace(/\\/g, '/'))) pendingServerRestart = true
        onChange()
      })
    } catch (err) {
      console.warn(`[dev:browser] could not watch ${dir}: ${err.message}`)
    }
  }

  process.on('SIGINT', async () => {
    shuttingDown = true
    if (server) server.kill('SIGTERM')
    await sleep(500)
    process.exit(0)
  })

  console.log('[dev:browser] watching for changes (Ctrl+C to stop)...')
}

void main()
