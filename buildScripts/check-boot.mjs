// Boot check: serve the built site (dist/) and open it in a headless Chrome. It fails when the page throws while loading, when the browser hub does not start, or when the splash never clears (the "Loading your chats and settings…" screen that stays forever).
// Run `bun run build` first. Needs Chrome (CHROME=/path, or google-chrome / chromium on the PATH). No network, no model, nothing paid.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, normalize } from 'node:path'
import { ROOT } from './lib/paths.js'

const DIST = join(ROOT, 'dist')
const WAIT_MS = 70000 // the splash holds 4 s and gives up at 40 s
if (!existsSync(join(DIST, 'index.html'))) {
  console.error('dist/ is not built yet: run `bun run build` first')
  process.exit(1)
}

const find = () => {
  if (process.env.CHROME) return process.env.CHROME
  for (const n of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    if (spawnSync('which', [n], { encoding: 'utf8' }).status === 0) return n
  }
  return ''
}
const chrome = find()
if (!chrome) {
  console.error('boot check: no Chrome found (set CHROME=/path/to/chrome)')
  process.exit(1)
}

const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch(req) {
    const rel = normalize(decodeURIComponent(new URL(req.url).pathname)).replace(/^([/\\]|\.\.)+/, '')
    let f = join(DIST, rel)
    if (!f.startsWith(DIST)) return new Response('no', { status: 403 })
    if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html')
    return existsSync(f) ? new Response(Bun.file(f)) : new Response('not found', { status: 404 })
  },
})
const dir = mkdtempSync(join(tmpdir(), 'zod-boot-'))
const proc = spawn(
  chrome,
  [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu-sandbox',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--remote-debugging-port=0',
    `--user-data-dir=${dir}`,
    'about:blank',
  ],
  { stdio: ['ignore', 'ignore', 'pipe'] },
)

const done = (code, msg) => {
  console[code ? 'error' : 'log'](msg)
  proc.kill('SIGKILL')
  server.stop(true)
  try {
    rmSync(dir, { recursive: true, force: true })
  } catch {}
  process.exit(code)
}
setTimeout(() => done(1, `boot check: no answer from Chrome within ${WAIT_MS / 1000} s`), WAIT_MS + 20000).unref()

const wsUrl = await new Promise((resolve) => {
  let buf = ''
  proc.stderr.on('data', (d) => {
    buf += d
    const m = buf.match(/DevTools listening on (ws:\/\/\S+)/)
    if (m) resolve(m[1])
  })
  proc.on('exit', () => resolve(''))
})
if (!wsUrl) done(1, 'boot check: Chrome did not start')

const ws = new WebSocket(wsUrl)
await new Promise((r, j) => {
  ws.onopen = r
  ws.onerror = () => j(new Error('devtools socket'))
})
let n = 0
const waiting = new Map()
const errors = []
const events = []
ws.onmessage = (e) => {
  const m = JSON.parse(e.data)
  if (m.id && waiting.has(m.id)) {
    waiting.get(m.id)(m)
    waiting.delete(m.id)
  } else if (m.method) events.push(m)
}
const send = (method, params = {}, sessionId) =>
  new Promise((resolve) => {
    const id = ++n
    waiting.set(id, resolve)
    ws.send(JSON.stringify({ id, method, params, sessionId }))
  })

const { result: t } = await send('Target.createTarget', { url: 'about:blank' })
const { result: a } = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true })
const sid = a.sessionId
await send('Runtime.enable', {}, sid)
await send('Log.enable', {}, sid)
await send('Page.enable', {}, sid)
const BASE = `http://127.0.0.1:${server.port}/`
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true }, sid)
  return r.result?.result?.value
}

// 1. Without a paired daemon the splash does the setup itself: it must show its panel and hold the page, not throw or clear. (A daemon running on this
// computer counts as "not paired" here: the headless profile has no pairing.)
await send('Page.navigate', { url: BASE }, sid)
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
await send('Page.navigate', { url: `${BASE}?gate=off` }, sid)
const drain = () => {
  for (const ev of events.splice(0)) {
    const p = ev.params || {}
    if (ev.method === 'Runtime.exceptionThrown') {
      const d = p.exceptionDetails || {}
      errors.push(d.exception?.description || d.text || 'uncaught exception')
    } else if (ev.method === 'Log.entryAdded' && p.entry?.level === 'error' && p.entry?.source === 'javascript')
      errors.push(p.entry.text)
  }
}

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
