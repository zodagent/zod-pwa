// Boot check: serve the built site (dist/) and open it in a headless Chrome. It fails when the page throws while loading, when the browser hub does not start, or when the splash never clears (the "Loading your chats and settings…" screen that stays forever).
// Run `bun run build` first. Needs Chrome (CHROME=/path, or google-chrome / chromium on the PATH). No network, no model, nothing paid.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { findChrome, launchChrome, openPage, serveDir } from './lib/chrome.mjs'
import { startFakeDaemon } from './lib/fake-daemon.mjs'
import { ROOT } from './lib/paths.js'

const DIST = join(ROOT, 'dist')
const WAIT_MS = 70000 // the splash holds 4 s and gives up at 40 s
if (!existsSync(join(DIST, 'index.html'))) {
  console.error('dist/ is not built yet: run `bun run build` first')
  process.exit(1)
}

const chrome = findChrome()
if (!chrome) {
  console.error('boot check: no Chrome found (set CHROME=/path/to/chrome)')
  process.exit(1)
}

const server = serveDir(DIST)
const daemon = startFakeDaemon() // the page has no hub of its own: this is the daemon it pairs with (the real hub behind it)
const launched = await launchChrome(chrome, 'zod-boot-')
const done = (code, msg) => {
  console[code ? 'error' : 'log'](msg)
  launched.cleanup()
  server.stop(true)
  daemon.close()
  process.exit(code)
}
setTimeout(() => done(1, `boot check: no answer from Chrome within ${WAIT_MS / 1000} s`), WAIT_MS + 20000).unref()
if (!launched.wsUrl) done(1, 'boot check: Chrome did not start')

const BASE = `http://127.0.0.1:${server.port}/`
const { evalJs, drain, errors, navigate } = await openPage(launched.wsUrl, BASE)

// 1. Without a paired daemon the splash does the setup itself: it must show its panel and hold the page, not throw or clear. (A daemon running on this
// computer counts as "not paired" here: the headless profile has no pairing.)
let panel = false
for (let i = 0; i < 25 && !panel; i++) {
  await Bun.sleep(1000)
  panel = !!(await evalJs(`!!document.getElementById('zsetup') && window.__zgate === 1`))
}
if (!panel) {
  const seen = await evalJs(
    `JSON.stringify({splash: !!document.getElementById('zboot'), hub: !!window.__zodBrowserHub, gate: window.__zgate})`,
  )
  done(1, `boot check FAILED: with no paired daemon the splash showed no setup panel (${seen})`)
}

// 2. Then the real boot, with the gate off.
await navigate(`${BASE}?gate=off${daemon.hash}`)

const t0 = Date.now()
let state = ''
while (Date.now() - t0 < WAIT_MS) {
  await Bun.sleep(1000)
  drain()
  if (errors.length) break
  state =
    (await evalJs(
      `JSON.stringify({up: window.__zodUp === 1, hub: !!window.__zodBrowserHub, splash: !!document.getElementById('zboot'), status: document.getElementById('zst')?.textContent || ''})`,
    )) || ''
  if (state && !JSON.parse(state).splash) break
}
drain()
if (errors.length)
  done(1, `boot check FAILED: the page threw while loading\n  ${[...new Set(errors)].slice(0, 5).join('\n  ')}`)
const s = state ? JSON.parse(state) : {}
if (s.splash)
  done(
    1,
    `boot check FAILED: the splash never cleared in ${WAIT_MS / 1000} s (status: "${s.status}", webgl: ${s.up}, hub: ${s.hub})`,
  )
if (!s.up) done(1, 'boot check FAILED: WebGL did not start')
if (!s.hub) done(1, 'boot check FAILED: the browser hub did not start')
done(0, `boot ok: the page booted in ${((Date.now() - t0) / 1000).toFixed(1)} s with no errors`)
