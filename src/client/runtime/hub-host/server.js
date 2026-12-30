// The sidecar's HTTP face, for the daemon only: 127.0.0.1, a random port told on stdout, and a bearer token the daemon chose (ZOD_HUB_TOKEN). Nothing else may call it, and the
// daemon never forwards a caller's own claim of who it is.
//   POST /hub/call    { op?: 'step', step?, method, path, search, body, caller } -> { status, json | text }
//   GET  /hub/events  server-sent events: every hub event as one `data:` line (the same JSON text the page's chat socket got)
//   GET  /hub/status  { ok, version, runs }
import { timingSafeEqual } from 'node:crypto'

const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

export function serveHub({ host, token, port = 0 }) {
  const ok = (req) => {
    const h = req.headers.get('authorization') || ''
    return token.length >= 16 && h.startsWith('Bearer ') && same(h.slice(7), token)
  }
  return Bun.serve({
    hostname: '127.0.0.1',
    port,
    idleTimeout: 0,
    async fetch(req) {
      if (!ok(req)) return new Response('no', { status: 401 })
      const url = new URL(req.url)
      if (url.pathname === '/hub/status') return Response.json({ ok: true, runs: host.steps.runs.size })
      if (url.pathname === '/hub/events') {
        let stop = () => {}
        const body = new ReadableStream({
          start(c) {
            const enc = new TextEncoder()
            c.enqueue(enc.encode(': open\n\n'))
            stop = host.listen((text) => {
              try {
                c.enqueue(enc.encode(`data: ${text}\n\n`))
              } catch {
                stop()
              }
            })
          },
          cancel: () => stop(),
        })
        return new Response(body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' } })
      }
      if (url.pathname === '/hub/call' && req.method === 'POST') {
        let m
        try {
          m = await req.json()
        } catch {
          return Response.json({ status: 400, json: { ok: false, error: 'bad request' } })
        }
        try {
          return Response.json(await host.call(m))
        } catch (e) {
          return Response.json({ status: 500, json: { ok: false, error: String(e?.message || e) } })
        }
      }
      return new Response('not found', { status: 404 })
    },
  })
}
