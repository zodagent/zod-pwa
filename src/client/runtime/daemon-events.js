// The daemon's live stream (GET /api/daemon/events, Server-Sent Events), read from the page so the screen follows the daemon instead of asking it again and again:
//   event: status    the daemon's status JSON, when it is paused, paired, the extension connects or goes, or a session appears or is removed
//   event: activity  one finished tool call (who, which tool, ok); id: its sequence number
// Pure parts (the parser, the connection read from storage) are exported so they can be tested; watchDaemon is the one that touches the network. It reconnects by itself and
// asks for what it missed (Last-Event-ID). It only ever reads: the daemon is the source of truth, what arrives here is shown, never kept as the answer.

const SECRETS_KEY = 'zod-browser:secrets' // where this browser keeps its access to the daemon (the hub reads the same)

/** One event block of a stream: its lines are `event:`, `data:`, `id:` or a comment. */
function parseBlock(block) {
  const ev = { event: 'message', data: '', id: '' }
  for (const line of block.split('\n')) {
    if (!line || line[0] === ':') continue
    const c = line.indexOf(':')
    const k = c < 0 ? line : line.slice(0, c)
    const v = c < 0 ? '' : line.slice(c + 1).replace(/^ /, '')
    if (k === 'event') ev.event = v
    else if (k === 'data') ev.data += (ev.data ? '\n' : '') + v
    else if (k === 'id') ev.id = v
  }
  return ev
}

/** A parser for a Server-Sent Events stream: feed it text as it arrives, it returns the events that are complete. */
export function createSseParser() {
  let buf = ''
  return (chunk) => {
    buf += String(chunk).replace(/\r\n?/g, '\n')
    const parts = buf.split('\n\n')
    buf = parts.pop() || ''
    return parts.map(parseBlock).filter((ev) => ev.data || ev.event !== 'message')
  }
}

/**
 * This browser's access to the daemon, { port, token } (or { url, token } for a daemon on another computer), from the shared storage; null when it is not paired.
 * @returns {{ url?: string, port?: number, token: string } | null}
 */
export function readConn(win) {
  try {
    const d = JSON.parse(win.localStorage.getItem(SECRETS_KEY) || '{}')?.daemon
    const c = typeof d === 'string' ? JSON.parse(d) : d
    return (c?.port || c?.url) && c?.token
      ? { ...(c.url ? { url: String(c.url) } : { port: Number(c.port) }), token: String(c.token) }
      : null
  } catch {
    return null
  }
}

const RETRY = [1000, 2000, 4000, 8000, 10000]

/**
 * Follows the stream until stop() is called. onEvent(name, data, id) gets each event (data parsed from JSON); onOpen() when the stream is up; onClose(why) when it ends or
 * cannot start. A lost stream is opened again after 1, 2, 4, 8 and then every 10 seconds, with the last event id so nothing is missed.
 */
export function watchDaemon(
  win,
  { onEvent, onOpen = () => {}, onClose = (_why) => {}, fetchImpl = (u, i) => win.fetch(u, i) },
) {
  const stopper = new AbortController()
  let last = ''
  let tries = 0
  const tell = (ev) => {
    if (ev.id) last = ev.id
    let data = null
    try {
      data = ev.data ? JSON.parse(ev.data) : null
    } catch {}
    onEvent(ev.event, data, ev.id)
  }
  async function once() {
    const conn = readConn(win)
    if (!conn) throw new Error('not paired')
    const res = await fetchImpl(`${conn.url || `http://127.0.0.1:${conn.port}`}/api/daemon/events`, {
      headers: { authorization: `Bearer ${conn.token}`, ...(last ? { 'last-event-id': last } : {}) },
      signal: stopper.signal,
    })
    if (!res.ok || !res.body) throw new Error(`the daemon answered ${res.status}`)
    onOpen()
    tries = 0
    const feed = createSseParser()
    const reader = res.body.getReader()
    const text = new TextDecoder()
    for (;;) {
      const { value, done } = await reader.read()
      if (done) throw new Error('the stream ended')
      for (const ev of feed(text.decode(value, { stream: true }))) tell(ev)
    }
  }
  void (async () => {
    while (!stopper.signal.aborted) {
      try {
        await once()
      } catch (e) {
        if (stopper.signal.aborted) return
        onClose(String(e?.message || e))
      }
      await new Promise((r) => setTimeout(r, RETRY[Math.min(tries++, RETRY.length - 1)]))
    }
  })()
  return () => stopper.abort()
}
