// Screens check: serve the built site (dist/), open it in a headless Chrome on a fresh profile, and open every screen the chat can open by typing
// its name in the message box and pressing Enter: settings, wallpaper, shortcuts, notifications, routines, connectors, usage, context, update,
// daemon, search, home. It prints which mode it ran in:
//   - "app" (the page runs on the browser hub, `?hub=browser`, which skips the daemon gate): every screen is walked;
//   - "install screen only" (the daemon gate holds the page, as it does with no daemon when the hub is not bypassed): there are no screens to walk,
//     so it checks the setup panel is up and the page threw nothing, and says so.
//
// The page is ONE WebGL canvas, so there is no DOM to read. For each screen this checks, and names the screen when one fails:
//   1. nothing threw (uncaught exceptions, unhandled promise rejections, console.error) while it opened and drew;
//   2. the picture of the chat area changed within 5 s of pressing Enter (the screen appeared);
//   3. the hub answers the routes the screen reads (window.__zodBrowserHub.handle);
//   4. the canvas is not blank (a screenshot per screen is saved in the folder printed at the end; they are never committed).
// It cannot read what a screen says, so it cannot see text running past a card's edge, a wrong label or any other drawn-but-wrong pixels, and
// it cannot tell that the RIGHT screen opened (only that something drew and nothing threw). Look at the screenshots for that.
// It does not press the Settings group tiles: they are canvas regions with no way to find them from outside.
//
// Run `bun run build` first. Needs Chrome (CHROME=/path, or google-chrome / chromium on the PATH). No network, no model, nothing paid.
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findChrome, launchChrome, openPage, serveDir } from './lib/chrome.mjs'
import { startFakeDaemon } from './lib/fake-daemon.mjs'
import { ROOT } from './lib/paths.js'

const DIST = join(ROOT, 'dist')
const BOOT_MS = 70000 // the splash holds 4 s and gives up at 40 s
const SCREEN_MS = 5000 // a screen has to appear within this long of pressing Enter
const SETTLE_MS = 700 // frames drawn after it appeared, so a draw that throws is seen
const W = 1280
const H = 800
const CHAT = { x: 0, y: 0, width: W, height: Math.round(H * 0.55), scale: 0.5 } // the chat area, above the message box (its caret blinks)

/** What is typed, and the hub routes that screen reads: [method, path, body]. */
// `-- --relays`: a daemon that has relays (API level 5), where one Relays page stands for Routines and Connectors
const RELAYS = process.argv.includes('--relays')
const SCREENS = [
  [
    'settings',
    [
      ['GET', '/api/unified'],
      ['GET', '/api/models'],
      ['GET', '/api/files/workspace/'],
    ],
  ],
  ['wallpaper', [['GET', '/api/wallpaper/library?offset=0&limit=24']]],
  ['shortcuts', []],
  ['notifications', [['POST', '/api/notifications/op', { op: 'readAll' }]]],
  ['routines', [['GET', '/api/schedules']]],
  [
    'connectors',
    [
      ['GET', '/api/connectors'],
      ['GET', '/api/connectors/catalog'],
    ],
  ],
  ['usage', [['GET', '/flow/zod/chats']]],
  [
    'context',
    [
      ['GET', '/api/workspace'],
      ['GET', '/flow/llm/window'],
    ],
  ],
  ['update', [['GET', '/api/updater/status']]],
  ['daemon', [['GET', '/api/daemon']]],
  ['search', [['GET', '/flow/zod/chats']]],
  ['home', []],
  ...(RELAYS
    ? [
        [
          'relays',
          [
            ['GET', '/api/relays'],
            ['GET', '/api/relays/issues-mail'],
          ],
        ],
        ['connected apps', [['GET', '/api/relays']]],
      ]
    : []),
]

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('dist/ is not built yet: run `bun run build` first')
  process.exit(1)
}
const chrome = findChrome()
if (!chrome) {
  console.error('screens check: no Chrome found (set CHROME=/path/to/chrome)')
  process.exit(1)
}

const shots = mkdtempSync(join(tmpdir(), 'zod-screens-'))
const server = serveDir(DIST)
const daemon = startFakeDaemon({ apiLevel: RELAYS ? 5 : 4 }) // the page's hub is the daemon's: the real hub behind a stand-in daemon
const launched = await launchChrome(chrome, 'zod-screens-profile-')
const done = (code, msg) => {
  console[code ? 'error' : 'log'](msg)
  console.log(`screenshots: ${shots}`)
  launched.cleanup()
  server.stop(true)
  daemon.close()
  process.exit(code)
}
const fail = (screen, why) => done(1, `screens check FAILED on "${screen}": ${why}`)
setTimeout(() => done(1, 'screens check FAILED: took longer than 4 minutes'), 240000).unref()
if (!launched.wsUrl) done(1, 'screens check: Chrome did not start')

const { send, evalJs, drain } = await openPage(
  launched.wsUrl,
  `http://127.0.0.1:${server.port}/?hub=browser${daemon.hash}`,
  {
    watchConsole: true,
  },
)
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false })

/* ---------- the page, as a person uses it ---------- */
const sleep = (ms) => Bun.sleep(ms)
const key = (type, k, extra = {}) => send('Input.dispatchKeyEvent', { type, key: k, ...extra })
const press = async (k, extra = {}) => {
  await key('rawKeyDown', k, extra)
  await key('keyUp', k, extra)
}
/** Put the cursor in the message box (Ctrl+E) and type a line. */
const typeText = async (text) => {
  await press('e', { code: 'KeyE', windowsVirtualKeyCode: 69, modifiers: 2 })
  await send('Input.insertText', { text })
}
const enter = () => press('Enter', { code: 'Enter', windowsVirtualKeyCode: 13 })
const fingerprint = async () => {
  const { result } = await send('Page.captureScreenshot', { format: 'png', clip: CHAT })
  return createHash('sha1').update(result.data).digest('hex')
}
const threw = (screen, what) => {
  const bad = drain()
  if (bad.length) fail(screen, `the page threw ${what}\n  ${[...new Set(bad)].slice(0, 4).join('\n  ')}`)
}

/** Wait for the chat area to look different from `before`; returns the seconds it took, or fails the screen. */
const appeared = async (screen, before, t0) => {
  while (Date.now() - t0 < SCREEN_MS) {
    threw(screen, 'while opening it')
    if ((await fingerprint()) !== before) return (Date.now() - t0) / 1000
    await sleep(50)
  }
  return fail(screen, `nothing appeared within ${SCREEN_MS / 1000} s of pressing Enter (the chat area did not change)`)
}

/** Does the page still draw? Saves the screenshot. */
const looks = async (screen, file) => {
  await sleep(SETTLE_MS)
  threw(screen, 'while drawing it')
  const { result } = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(shots, `${file}.png`), Buffer.from(result.data, 'base64'))
  // how many different colours the picture has (a blank or one-colour canvas has hardly any)
  const colours = await evalJs(
    `(async () => {
      const b = await createImageBitmap(await (await fetch('data:image/png;base64,${result.data}')).blob())
      const c = document.createElement('canvas'); c.width = 64; c.height = 64
      const x = c.getContext('2d'); x.drawImage(b, 0, 0, 64, 64)
      const d = x.getImageData(0, 0, 64, 64).data, seen = new Set()
      for (let i = 0; i < d.length; i += 4) seen.add((d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4))
      return seen.size
    })()`,
  )
  if (!(colours >= 6)) fail(screen, `the canvas is blank (${colours} colours in its screenshot)`)
}

/** Ask the hub for what a screen reads: it has to answer without an error status. */
const routesOf = async (screen, routes) => {
  for (const [method, path, body] of routes) {
    const [p, q = ''] = path.split('?')
    const r = await evalJs(
      `window.__zodBrowserHub.handle(${JSON.stringify(method)}, ${JSON.stringify(p)}, ${JSON.stringify(q ? `?${q}` : '')}, ${JSON.stringify(body ? JSON.stringify(body) : '')}).then((r) => ({ status: r.status, ok: r.json?.ok }), (e) => ({ error: String(e) }))`,
    )
    if (!r || r.error) fail(screen, `the hub threw on ${method} ${path}: ${r?.error}`)
    if (r.status >= 400) fail(screen, `the hub answered ${r.status} on ${method} ${path}`)
    if (r.ok === false && path !== '/api/models') fail(screen, `the hub answered "not ok" on ${method} ${path}`)
  }
}

/* ---------- boot: the app, or the install screen ---------- */
const t0 = Date.now()
let mode = ''
while (!mode) {
  await sleep(500)
  threw('boot', 'while loading')
  const s = await evalJs(
    `JSON.stringify({ app: !document.getElementById('zboot') && !!window.__zodBrowserHub && window.__zodUp === 1, install: !!document.getElementById('zsetup') && window.__zgate === 1 })`,
  )
  const j = s ? JSON.parse(s) : {}
  // all in place, the splash waits for a key before it opens the app: press one, as a person does
  if (await evalJs(`!!document.querySelector('#zsetup .zgo:not([hidden])')`))
    await press('Enter', { code: 'Enter', windowsVirtualKeyCode: 13 })
  if (j.app) mode = 'app'
  else if (j.install) mode = 'install'
  else if (Date.now() - t0 > BOOT_MS)
    fail('boot', `the page neither came up nor showed the install screen in ${BOOT_MS / 1000} s`)
}
await sleep(1000)
threw('boot', 'while settling')
if (mode === 'install') {
  await looks('install screen', '00-install')
  done(
    0,
    'screens ok (mode: install screen only): the daemon gate holds the page and shows its setup panel, so there are no chat screens to walk; nothing threw.',
  )
}
await looks('first screen', '00-first')

/* ---------- every screen, by typing its name ---------- */
const report = []
let n = 0
for (const [name, routes] of SCREENS) {
  await typeText(name)
  await sleep(150)
  const before = await fingerprint() // (with the name typed, so the box emptying is not taken for a screen)
  const start = Date.now()
  await enter()
  const secs = await appeared(name, before, start)
  await routesOf(name, routes)
  await looks(name, `${String(++n).padStart(2, '0')}-${name}`)
  report.push(`${name} ${secs.toFixed(2)} s`)
}

threw('end', 'at the end')
done(
  0,
  `screens ok (mode: app, browser hub): ${n} screens opened, nothing threw, none slower than ${SCREEN_MS / 1000} s, canvas drawn each time\n  ${report.join('\n  ')}`,
)
