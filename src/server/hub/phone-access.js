// ── Phone access: open Zod on a phone on the same Wi-Fi, by scanning a code ──────────────────────────────────────────────────────────
// Zod listens on this computer only, and has no sign-in, so it is never opened to the network by default. Switching Phone access on in
// Settings starts a second listener here that:
//   · needs a pairing token: the QR code carries it once (?pair=…), the phone keeps it in a cookie, nobody else can use the address
//   · forwards everything to the real server the way a reverse proxy does (x-forwarded-for), so Zod treats the phone as a remote caller:
//     it can read the app and chat, but it cannot write state, run tools or read this computer's files (local-hub.js, request-identity.js)
//   · switches itself off after a while without use, or when asked
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { networkInterfaces } from 'node:os'

const COOKIE = 'zod_phone'
const IDLE_MS = 30 * 60 * 1000
const VIRTUAL = /^(docker|br-|veth|virbr|vmnet|vboxnet|utun|tun|tap|zt|wg)/i

/** This computer's addresses on a network a phone could be on: real Wi-Fi / Ethernet adapters first, then the rest. */
export function lanAddresses() {
  const out = []
  for (const [name, ifaces] of Object.entries(networkInterfaces())) {
    for (const i of ifaces || []) {
      if (i.family === 'IPv4' && !i.internal) out.push({ name, address: i.address, virtual: VIRTUAL.test(name) })
    }
  }
  return out.sort((a, b) => a.virtual - b.virtual)
}

const same = (a, b) => {
  const x = Buffer.from(String(a || ''))
  const y = Buffer.from(String(b || ''))
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y)
}
const cookieOf = (req, name) => {
  const m = (req.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`))
  return m ? decodeURIComponent(m[1]) : ''
}
const DENIED = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font:16px system-ui;padding:2rem;line-height:1.5"><h2>Scan the code again</h2><p>This address needs the code shown in Zod on your computer (Settings, Phone).</p>`

// headers that belong to one hop only
const HOP = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'upgrade',
  'proxy-connection',
  'te',
  'trailer',
  'host',
  'accept-encoding',
  'cookie',
])

/**
 * @param {{ mainPort: () => number, log?: { info: Function } }} deps  the real server's port (read when needed) and a logger
 */
export function createPhoneAccess({ mainPort, log }) {
  let server = null
  let token = ''
  let idle = null

  const touch = () => {
    if (idle) clearTimeout(idle)
    idle = setTimeout(() => stop(), IDLE_MS)
    idle.unref?.()
  }

  const upstreamHeaders = (req, ip) => {
    const h = new Headers()
    for (const [k, v] of req.headers)
      if (!HOP.has(k.toLowerCase()) && k.toLowerCase() !== 'x-forwarded-for') h.set(k, v)
    const host = req.headers.get('host') || ''
    // the page's own address is kept as Host, so the server's same-host rule for a browser's Origin is satisfied
    h.set('host', host)
    h.set('x-forwarded-for', ip)
    h.set('x-forwarded-host', host)
    h.set('accept-encoding', 'identity')
    return h
  }

  async function forward(req, url, ip) {
    const target = `http://127.0.0.1:${mainPort()}${url.pathname}${url.search}`
    const init = { method: req.method, headers: upstreamHeaders(req, ip), redirect: 'manual' }
    if (req.method !== 'GET' && req.method !== 'HEAD') init.body = await req.arrayBuffer()
    try {
      const r = await fetch(target, init)
      const out = new Headers(r.headers)
      out.delete('content-encoding')
      out.delete('content-length')
      return new Response(r.body, { status: r.status, headers: out })
    } catch {
      return new Response('Zod is not answering on this computer.', { status: 502 })
    }
  }

  function authorize(req, url) {
    const given = url.searchParams.get('pair')
    if (given && same(given, token)) {
      url.searchParams.delete('pair')
      const clean = `${url.pathname}${url.search}` || '/'
      return new Response(null, {
        status: 302,
        headers: { location: clean, 'set-cookie': `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400` },
      })
    }
    return same(cookieOf(req, COOKIE), token)
      ? null
      : new Response(DENIED, { status: 401, headers: { 'content-type': 'text/html' } })
  }

  async function handle(req, srv) {
    const url = new URL(req.url)
    const denied = authorize(req, url)
    if (denied) return denied
    touch()
    const ip = srv.requestIP(req)?.address || 'unknown'
    if ((req.headers.get('upgrade') || '').toLowerCase() === 'websocket') {
      const headers = upstreamHeaders(req, ip)
      const origin = req.headers.get('origin')
      if (origin) headers.set('origin', origin)
      const up = `ws://127.0.0.1:${mainPort()}${url.pathname}${url.search}`
      if (srv.upgrade(req, { data: { up, headers: Object.fromEntries(headers) } })) return undefined
      return new Response('websocket upgrade failed', { status: 400 })
    }
    return forward(req, url, ip)
  }

  const websocket = {
    open(ws) {
      const queue = []
      const up = new WebSocket(ws.data.up, { headers: ws.data.headers })
      ws.data.link = up
      ws.data.queue = queue
      up.onopen = () => {
        for (const m of queue.splice(0)) up.send(m)
      }
      up.onmessage = (e) => {
        try {
          ws.send(e.data)
        } catch {}
      }
      up.onclose = () => {
        try {
          ws.close()
        } catch {}
      }
      up.onerror = () => {
        try {
          ws.close()
        } catch {}
      }
    },
    message(ws, m) {
      touch()
      const up = ws.data.link
      if (up?.readyState === 1) up.send(m)
      else ws.data.queue?.push(m)
    },
    close(ws) {
      try {
        ws.data.link?.close()
      } catch {}
    },
  }

  function urls() {
    if (!server) return []
    return lanAddresses().map((a) => `http://${a.address}:${server.port}/?pair=${token}`)
  }

  function status() {
    const on = !!server
    return {
      reachable: on,
      on,
      port: server?.port || null,
      addresses: on ? lanAddresses() : [],
      urls: urls(),
      idleMinutes: IDLE_MS / 60000,
    }
  }

  function start() {
    if (server) return status()
    token = randomBytes(18).toString('hex')
    server = Bun.serve({ hostname: '0.0.0.0', port: 0, idleTimeout: 255, fetch: handle, websocket })
    touch()
    log?.info?.(`phone access on (port ${server.port})`)
    return status()
  }

  function stop() {
    if (idle) clearTimeout(idle)
    idle = null
    try {
      server?.stop(true)
    } catch {}
    if (server) log?.info?.('phone access off')
    server = null
    token = ''
    return status()
  }

  return { status, start, stop }
}
