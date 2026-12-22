// ── Is this request from the computer Zod runs on? ───────────────────────────────────────────────────────────────────────────
// One rule, in one place, for every route that asks (the API, the browser extension's WebSocket, /mcp). A tunnel or reverse proxy reaches
// the server from 127.0.0.1, so a forwarded header makes a request remote whatever its socket says. ZOD_REMOTE_DESKTOP is the explicit
// owner opt-out: it treats a network caller as the local desktop and is the only thing that does.
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const PROXY_HEADERS = ['x-forwarded-for', 'forwarded', 'x-real-ip', 'x-forwarded-host']

const header = (headers, name) => {
  if (!headers) return ''
  if (typeof headers.get === 'function') return headers.get(name) || ''
  return headers[name] || headers[name.toLowerCase()] || ''
}
export const proxied = (headers) => PROXY_HEADERS.some((name) => !!header(headers, name))

// A socket address alone is not identity: a loopback socket with proxy headers came from somewhere else.
function isRemoteAddress(address, { proxied: viaProxy = false, remoteDesktop = false } = {}) {
  if (remoteDesktop) return false
  return !LOOPBACK.has(String(address || '')) || !!viaProxy
}

// The live form used by the server. A request whose address cannot be read is remote (fail closed).
export function remoteOf(srv, req) {
  try {
    const address = srv && typeof srv.requestIP === 'function' ? srv.requestIP(req)?.address || '' : ''
    return isRemoteAddress(address, {
      proxied: proxied(req?.headers),
      remoteDesktop: !!process.env.ZOD_REMOTE_DESKTOP,
    })
  } catch {
    return true
  }
}
