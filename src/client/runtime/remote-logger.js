// Zod Agent — forwards the webview's console output to the Bun process's
// own terminal.
//
// Electrobun's webview console never reaches Bun's stdout (see the comment on
// `winClose` in main.js) — the two processes have completely separate
// consoles. That made "what's the client actually doing" impossible to see
// without opening devtools. This module closes that gap: every
// `createLogger(...)` call anywhere in the client bundle (logger.js's
// `remoteSink` hook) AND every direct `console.log/info/warn/error/debug`
// call, plus uncaught errors/rejections, get POSTed to `/api/log` so they
// print in the same terminal as the server's own logs.
//
// Logs made before the hub connection is ready (most of boot) are buffered
// and flushed once `window.zodDesktop` has a real `raw`-capable surface.

import { setRemoteSink } from '../../server/core/logger.js'

const MAX_BUFFER = 500
let buffer = []
let send = null // (payload) => void, installed once the hub is reachable

function serializeArg(arg) {
  if (arg instanceof Error) return { __error: true, message: arg.message, stack: arg.stack }
  if (typeof arg === 'function') return `[Function: ${arg.name || 'anonymous'}]`
  if (typeof arg === 'undefined') return undefined
  try {
    // Round-trip through JSON so DOM nodes / circular refs / class instances
    // never throw at the network boundary — worst case they degrade to "{}".
    return JSON.parse(JSON.stringify(arg))
  } catch {
    return String(arg)
  }
}

// `raw` holds the ORIGINAL args (not yet serialized) — enqueue() itself must
// stay cheap (just a push), because it runs synchronously inline with
// whatever code just logged something. A debounced-save timer that logs a
// large state object, for example, must not have this forwarding's
// JSON-cloning + network call added to its own execution time — that's
// exactly what was tripping the browser's "slow setTimeout handler"
// warnings once logging got wired up. The actual serialize+send work is
// drained on its own macrotask below instead.
function enqueue(raw) {
  buffer.push(raw)
  if (buffer.length > MAX_BUFFER) buffer.shift()
  scheduleDrain()
}

let drainScheduled = false
function scheduleDrain() {
  if (drainScheduled) return
  drainScheduled = true
  setTimeout(() => {
    drainScheduled = false
    const pending = buffer
    buffer = []
    if (!send) {
      buffer = pending
      return
    } // not connected yet — keep buffered
    for (const { level, context, args } of pending) {
      send({ level, context, args: args.map(serializeArg) })
    }
  }, 0)
}

async function post(baseUrl, payload) {
  try {
    await fetch(`${baseUrl}/api/log`, {
      method: 'POST',
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
  } catch {
    // Best-effort only — never let log forwarding itself break the app or
    // spam the (real) console with its own failures.
  }
}

// Called once `window.zodDesktop` (installed by api-client.js) has a working
// hub connection. Wires up the real sender and flushes anything buffered
// during boot.
export function connectRemoteLogger(baseUrl) {
  send = (payload) => {
    void post(baseUrl, payload)
  }
  if (buffer.length) scheduleDrain()
}

let installed = false

export function installRemoteLogger() {
  if (installed || typeof window === 'undefined') return
  installed = true

  // 1) Structured logs from createLogger(...) instances everywhere in the
  // client bundle — args are the ORIGINAL (unstyled) arguments, not the
  // browser-devtools %c-formatted console call, so they print cleanly in a
  // plain terminal.
  setRemoteSink((level, context, args) => {
    enqueue({ level, context, args })
  })

  // 2) Raw console.* calls that don't go through createLogger (third-party
  // libs, stray debugging console.log's). Skip anything that looks like it
  // already came from a Logger (starts with our %c styling) to avoid
  // double-reporting the same line via two paths.
  const methods = ['log', 'info', 'warn', 'error', 'debug']
  for (const method of methods) {
    const original = console[method].bind(console)
    console[method] = (...args) => {
      original(...args)
      if (typeof args[0] === 'string' && args[0].includes('%c')) return // already sent via the sink above
      const level = method === 'log' ? 'info' : method
      enqueue({ level, context: 'console', args })
    }
  }

  // 3) Uncaught exceptions — forwarded to server log.
  // Note: unhandled promise rejections are already caught by bootstrap.js's
  // own handler and routed through the logger → remoteSink → enqueue path
  // above, so we do NOT add a second unhandledrejection listener here (that
  // would double-report every rejection).
  window.addEventListener('error', (e) => {
    const filename = e.filename || ''
    if (/^chrome-extension:\/\//.test(filename)) return // third-party extension noise
    if (/^ResizeObserver loop/.test(e.message || '')) return // a harmless layout warning from the browser, not an error
    enqueue({
      level: 'error',
      context: 'window',
      args: [`Uncaught: ${e.message}`, `${filename}:${e.lineno}:${e.colno}`],
    })
  })
}
