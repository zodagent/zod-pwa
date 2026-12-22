// ZOD Agent — webview chat client.
// Subscribes to the Bun engine's streaming channel (/zod-chat) and forwards
// run events to registered handlers. The run page registers a handler
// that applies the events to its local store, so the UI never runs the loop
// itself — Bun does, and the webview is a pure renderer.

let ws = null
let handlers = []
let started = false

// Exposed so bootstrap.js's splash-readiness gate can require the stream to be
// live before revealing the app (see ARCHITECTURE-TARGET.md §4.2) — previously
// readiness was storage-hydration alone, so the splash could clear while the
// WS was still connecting (or had failed to connect at all), landing the user
// on a UI where the first chat send silently had no run-event channel yet.
if (typeof window !== 'undefined') window.__zodChatConnected = false

// the stream came back after it was lost (the server restarted, the network dropped): what the window believed was running may have ended
const reopen = []
let wasLost = false
export function onChatReopen(fn) {
  if (typeof fn === 'function') reopen.push(fn)
}

export function onChatEvent(fn) {
  if (typeof fn === 'function') handlers.push(fn)
  return () => {
    handlers = handlers.filter((h) => h !== fn)
  }
}

function dispatch(runId, event) {
  for (const fn of handlers) {
    try {
      fn({ runId, event })
    } catch (e) {
      console.warn('[chat-client] handler error', e)
    }
  }
}

// Every early-return path below MUST schedule a retry itself — only a
// WebSocket that actually opened relies on onclose to do that. This used to
// just `return` on a failed chatInfo() call or a synchronous WebSocket
// constructor throw (both real possibilities: chatInfo() is an RPC that can
// reject, and `new WebSocket(url)` throws for a malformed URL) with nothing
// left to ever call connect() again — the chat stream channel died silently,
// for good, with no error visible anywhere except a debug log, and the only
// recovery was restarting the app.
function retry() {
  setTimeout(connect, 3000)
}

async function connect() {
  let info
  try {
    const raw = await window.zodDesktop?.chatInfo?.()
    info = typeof raw === 'string' ? JSON.parse(raw) : raw
  } catch (e) {
    console.warn('[chat-client] chatInfo failed, retrying', e)
    retry()
    return
  }
  if (!info?.url) {
    retry()
    return
  }
  const proto = info.url.startsWith('https') ? 'wss' : 'ws'
  let tok = ''
  try {
    tok = localStorage.getItem('zod:session') || ''
  } catch {}
  const q = new URLSearchParams()
  if (tok) q.set('zod_auth', tok)
  if (window.__zodWinToken) q.set('zod_win', window.__zodWinToken) // the desktop window's secret (origin-guard.js)
  const url = `${proto}://${info.url.replace(/^https?:\/\//, '')}/zod-chat${q.size ? `?${q}` : ''}`
  try {
    ws = new WebSocket(url)
  } catch (e) {
    console.warn('[chat-client] WebSocket construction failed, retrying', e)
    retry()
    return
  }
  ws.onopen = () => {
    if (typeof window !== 'undefined') window.__zodChatConnected = true
    // the stream is live: what the server says is running is asked again. On the first open too, not only after a lost stream: a
    // page that has just loaded may have asked before the hub was answering, and the working marks have to be true from the first paint
    for (const fn of reopen) fn(wasLost) // wasLost true: read everything again; the first open: the running list only
    wasLost = false
  }
  ws.onmessage = (e) => {
    let m
    try {
      m = JSON.parse(e.data)
    } catch {
      return
    }
    if (m && m.type === 'chat') dispatch(m.runId, m.event)
  }
  ws.onclose = (e) => {
    if (typeof window !== 'undefined') window.__zodChatConnected = false
    wasLost = true
    // 1012: another vault was opened (the server dropped the stream on purpose), so reconnect at once to the vault now open
    if (e && e.code === 1012) {
      setTimeout(connect, 50)
      return
    }
    retry()
  }
  ws.onerror = () => {
    try {
      ws.close()
    } catch {}
  }
}

export function initChatClient() {
  if (started || typeof window === 'undefined') return
  started = true
  // zodDesktop may not be ready immediately on the remote web view.
  const tryConnect = () => {
    if (window.zodDesktop?.chatInfo) void connect()
    else setTimeout(tryConnect, 1000)
  }
  tryConnect()
}
