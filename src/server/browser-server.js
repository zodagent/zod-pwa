// Zod Agent — Standalone browser server.
//
// Starts the Bun app server (local-hub.js) and serves the built SPA from
// dist-desktop/ so the app can be accessed from any browser on localhost.
// No Electrobun dependency — pure Bun HTTP server.

import { existsSync, mkdirSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startLocalHub } from './hub/local-hub.js'
import { appMode } from './hub/mode.js'
import { startScheduler } from './runs/scheduler.js'

// This entrypoint is the browser server, so it defaults to `web` (see src/server/hub/mode.js). ZOD_MODE is honoured only for
// the log line here — a browser server always serves the SPA; use the desktop app (`bun run both`) for a window too.
const MODE = appMode('web')

const THIS_DIR = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(THIS_DIR, '..', '..')
const DIST_DIR = join(REPO_ROOT, 'dist-desktop')

const STORAGE_DIR = defaultDataDir()
mkdirSync(STORAGE_DIR, { recursive: true })

// Read version from package.json
import { readFileSync } from 'node:fs'
import { defaultDataDir } from './core/data-root.js'

const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf-8'))
const APP_VERSION = pkg.version

if (!existsSync(DIST_DIR)) {
  console.error(`[browser] dist-desktop/ not found at ${DIST_DIR}`)
  console.error("[browser] Run 'bun run build' first to build the SPA.")
  process.exit(1)
}

// electrobun-webview-bridge.js and boot-paint.js are handled directly in
// local-hub.js's static-file response (a missing-on-disk stub served inline)
// rather than written to dist-desktop/ here — a dev rebuild wipes and
// recreates that whole directory on every source change without restarting
// this process, which silently erased a startup-written stub file and
// brought the "missing script" 404s straight back. See local-hub.js.

// Bundled (featured) wallpapers + thumbnails served over /zwall-asset/ — see
// local-hub.js's handler and main.js's findBundledDir() for why this exists
// (the CEF `views://` scheme can't serve arbitrary sub-paths on desktop).
// This was never wired up for browser mode at all: startLocalHub's
// `bundledWallpapers` defaults to null, and the route 404s everything
// under /zwall-asset/ when it's null — not just a missing file, EVERY file,
// including the wallpaper picker's own thumbnails. `bun run build` already
// copies src/client/assets/wallpapers/ into dist-desktop/wallpapers/
// (copyPublic() in buildScripts/build.js), so that's the real directory to
// point at here.
const BUNDLED_WALLPAPERS = join(DIST_DIR, 'wallpapers')

// Start the app server with static file serving enabled
const hub = startLocalHub({
  name: 'Zod Browser',
  version: APP_VERSION,
  staticDir: DIST_DIR,
  bundledWallpapers: existsSync(BUNDLED_WALLPAPERS) ? BUNDLED_WALLPAPERS : null,
})

// Start the scheduler (cron runs)
startScheduler({ hubServer: hub })
console.log(`[browser] Zod Agent running at ${hub.url} (mode: ${MODE})`)
console.log(`[browser] Open http://127.0.0.1:${hub.port} in your browser`)

// LAN URLs — always printed so the machine's local IP is visible, but only
// reachable from other devices when ZOD_WAN=1 bound the server to 0.0.0.0
// (see local-hub.js). This server has no auth, so anyone else on the same
// network can reach every route once that's on — that's the whole reason it's
// opt-in rather than the default.
{
  const nets = networkInterfaces()
  // Skip virtual interfaces (Docker bridges, veth pairs, etc.) — their
  // addresses are real IPv4s but not reachable from another physical
  // computer on the network, so printing them just invites someone to try
  // the wrong URL.
  const SKIP_IFACE = /^(docker|br-|veth|virbr|vboxnet|vmnet)/i
  const lanIps = Object.entries(nets)
    .filter(([name]) => !SKIP_IFACE.test(name))
    .flatMap(([, addrs]) => addrs)
    .filter((n) => n && n.family === 'IPv4' && !n.internal)
    .map((n) => n.address)
  if (lanIps.length) {
    const note = process.env.ZOD_WAN ? '' : '  (not reachable from other devices — run `bun run dev:browser:wan`)'
    for (const ip of lanIps) console.log(`[browser] Local IP: http://${ip}:${hub.port}${note}`)
  } else {
    console.log('[browser] No network IPv4 address was found on this machine.')
  }
}
