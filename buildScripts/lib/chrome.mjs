// Shared by the browser checks (check-boot, check-screens): find Chrome, serve dist/, start a headless Chrome with a fresh profile and talk to it
// over the DevTools protocol. No network, no model, nothing paid.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, normalize } from 'node:path'

/** The Chrome to use: CHROME=/path, or google-chrome / chromium on the PATH ('' when there is none). */
export function findChrome() {
  if (process.env.CHROME) return process.env.CHROME
  for (const n of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    if (spawnSync('which', [n], { encoding: 'utf8' }).status === 0) return n
  }
  return ''
}

/** Serve a folder (the built dist/) on a free local port. */
export function serveDir(root) {
  return Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(req) {
      const rel = normalize(decodeURIComponent(new URL(req.url).pathname)).replace(/^([/\\]|\.\.)+/, '')
      let f = join(root, rel)
      if (!f.startsWith(root)) return new Response('no', { status: 403 })
      if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html')
      return existsSync(f) ? new Response(Bun.file(f)) : new Response('not found', { status: 404 })
    },
  })
}

/** A headless Chrome on a fresh profile. Returns { wsUrl, cleanup } (wsUrl is '' when Chrome did not start). */
export async function launchChrome(chrome, prefix = 'zod-chrome-') {
  const dir = mkdtempSync(join(tmpdir(), prefix))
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
  const wsUrl = await new Promise((resolve) => {
    let buf = ''
    proc.stderr.on('data', (d) => {
      buf += d
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/)
      if (m) resolve(m[1])
    })
    proc.on('exit', () => resolve(''))
  })
  const cleanup = () => {
    proc.kill('SIGKILL')
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {}
  }
  return { wsUrl, cleanup }
}

/** What an event of the page says is wrong, or ''. */
function messageOf(ev, watchConsole) {
  const p = ev.params || {}
  if (ev.method === 'Runtime.exceptionThrown') {
    const d = p.exceptionDetails || {}
    return d.exception?.description || d.text || 'uncaught exception'
  }
  if (ev.method === 'Log.entryAdded' && p.entry?.level === 'error' && p.entry?.source === 'javascript')
    return p.entry.text
  if (watchConsole && ev.method === 'Runtime.consoleAPICalled' && p.type === 'error')
    return `console.error: ${(p.args || []).map((x) => x.value ?? x.description ?? '').join(' ')}`
  return ''
}

const benign = (msg) => /Access to fetch at 'http:\/\/127\.0\.0\.1:878\d\/api\/browser\/hello'/.test(msg)

/** Open a page in Chrome and watch it. `watchConsole` also counts console.error calls as errors (not only thrown exceptions and unhandled rejections). */
export async function openPage(wsUrl, url, { watchConsole = false } = {}) {
  const ws = new WebSocket(wsUrl)
  await new Promise((r, j) => {
    ws.onopen = r
    ws.onerror = () => j(new Error('devtools socket'))
  })
  let n = 0
  const waiting = new Map()
  const events = []
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.id && waiting.has(m.id)) {
      waiting.get(m.id)(m)
      waiting.delete(m.id)
    } else if (m.method) events.push(m)
  }
  const call = (method, params = {}, sessionId = undefined) =>
    new Promise((resolve) => {
      const id = ++n
      waiting.set(id, resolve)
      ws.send(JSON.stringify({ id, method, params, sessionId }))
    })
  const { result: t } = await call('Target.createTarget', { url: 'about:blank' })
  const { result: a } = await call('Target.attachToTarget', { targetId: t.targetId, flatten: true })
  const sid = a.sessionId
  const send = (method, params = {}) => call(method, params, sid)
  await send('Runtime.enable')
  await send('Log.enable')
  await send('Page.enable')
  await send('Page.navigate', { url })
  const errors = []
  /** Move what the page reported since the last call into `errors`; returns the new ones. */
  const drain = () => {
    const fresh = events
      .splice(0)
      .map((ev) => messageOf(ev, watchConsole))
      .filter((msg) => msg && !benign(msg))
    errors.push(...fresh)
    return fresh
  }
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.result?.exceptionDetails)
      throw new Error(r.result.exceptionDetails.exception?.description || 'evaluate failed')
    return r.result?.result?.value
  }
  const navigate = (to) => send('Page.navigate', { url: to })
  return { send, evalJs, drain, errors, navigate }
}
