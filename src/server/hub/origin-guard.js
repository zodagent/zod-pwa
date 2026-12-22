// ── Which web pages may talk to the local server? ───────────────────────────────────────────────────────────────────────────
// The server listens on this computer only, but a web page open in the person's own browser is also "this computer": any site can send
// requests to 127.0.0.1 (and, by pointing a name at 127.0.0.1, make them look same-site). Without a check a page could drive the agent
// (its terminal, files and keys). Two rules, applied to every request that is not a signed public route:
//   Host    on a loopback-only server the Host must be a loopback name (this blocks DNS rebinding);
//   Origin  a browser sends one on every cross-origin call and every WebSocket: it must be Zod's own page (loopback, or the desktop
//           window's views:// scheme), the Chrome extension, or the same host the request was sent to. Anything else is refused.
// Requests with no Origin (this server calling itself, connector programs, MCP clients, curl) are not a browser page and pass, unless the
// browser says the call is from another site (Sec-Fetch-Site: cross-site), which a plain image or form request does without an Origin.
import { randomUUID } from 'node:crypto'
import { resolve, sep } from 'node:path'
import { proxied } from './request-identity.js'

const LOOPBACK_NAMES = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])
const OWN_SCHEMES = new Set(['views:', 'chrome-extension:', 'moz-extension:', 'electrobun:'])

const hostName = (hostHeader) => {
  const h = String(hostHeader || '').toLowerCase()
  if (h.startsWith('[')) return h.slice(0, h.indexOf(']') + 1) // [::1]:8790
  return h.split(':')[0]
}

/**
 * Decide whether a request may be served. `open` is true when the server is reachable beyond this computer (ZOD_WAN or a hosted copy with
 * a password), where the Host is not a loopback name and the same-host rule is what applies.
 * @returns {{ ok: true } | { ok: false, why: string }}
 */
export function checkRequest(headers, { open = false } = {}) {
  const get = (n) => (typeof headers?.get === 'function' ? headers.get(n) : headers?.[n]) || ''
  const host = get('host')
  if (!open && host && !LOOPBACK_NAMES.has(hostName(host))) return { ok: false, why: 'host not allowed' }
  const origin = get('origin')
  if (origin) {
    let u
    try {
      u = new URL(origin)
    } catch {
      return { ok: false, why: 'origin not allowed' }
    }
    if (OWN_SCHEMES.has(u.protocol)) return { ok: true }
    if (
      (u.protocol === 'http:' || u.protocol === 'https:') &&
      (LOOPBACK_NAMES.has(u.hostname) || (open && u.host === host))
    )
      return { ok: true }
    return { ok: false, why: 'origin not allowed' }
  }
  if (get('sec-fetch-site') === 'cross-site') return { ok: false, why: 'cross-site request' }
  return { ok: true }
}

// What the app may hand to the system's "open" call. A link opens in the browser only as a web or mail link (never file:, a custom scheme
// or a script), and a file is opened with its own app only when it is not itself a program.
export const linkOk = (u) => /^(https?:|mailto:|tel:)/i.test(String(u || '').trim())
const PROGRAM =
  /\.(app|exe|com|bat|cmd|msi|msix|scr|lnk|ps1|vbs|jar|sh|bash|zsh|command|desktop|appimage|run|bin|workflow|action|pkg|dmg|apk|deb|rpm)$/i
export const fileOk = (p) => !PROGRAM.test(String(p || '').replace(/[\\/]+$/, ''))

// The desktop window's own page (views://) is not a web page the checks above can recognise: on Windows and macOS its requests carry no
// Origin and are marked cross-site, so every call from the app to its own server was refused. The native side hands the window this
// per-launch secret (hubInfo); the page sends it as the x-zod-window header (zod_win on a WebSocket). No web page can know it.
export const WINDOW_TOKEN = process.env.ZOD_WINDOW_TOKEN || randomUUID() // a second server of this app shares it

export function ownWindow(headers, url) {
  if (headers?.get('x-zod-window') === WINDOW_TOKEN) return true
  try {
    const origin = headers?.get('origin')
    return !!origin && new URL(origin).origin === url.origin
  } catch {
    return false
  }
}

// public images (the bundled and cached wallpapers) are drawn by CSS, which cannot send a header; they hold nothing private
const PUBLIC_GET = /^\/(zwall|zwall-asset)\//

/** The 403 for a request the guard refuses, or null to go on. A hosted copy, a network-open server and a proxied call use the same-host rule. */
export function refuse(headers, { method = 'GET', pathname = '', search = '' } = {}) {
  const get = (n) => (typeof headers?.get === 'function' ? headers.get(n) : headers?.[n]) || ''
  if (get('x-zod-window') === WINDOW_TOKEN) return null
  if (search && new URLSearchParams(search).get('zod_win') === WINDOW_TOKEN) return null
  if (method === 'OPTIONS') return null // a CORS preflight carries nothing and the answer allows nothing the real request is not checked for
  if ((method === 'GET' || method === 'HEAD') && PUBLIC_GET.test(pathname)) return null
  // opening the app's own page (a link, the Chrome extension, an agent driving a tab) is a top-level page load, which Chrome marks cross-site
  // when another extension or site started it. It returns only the page shell, nothing private; every call the page then makes carries its own Origin.
  if (
    method === 'GET' &&
    pathname === '/' &&
    get('sec-fetch-mode') === 'navigate' &&
    get('sec-fetch-dest') === 'document' &&
    !get('origin')
  )
    return null
  const open = !!(process.env.ZOD_WAN || process.env.ZOD_ACCESS_PASSWORD) || proxied(headers)
  const g = checkRequest(headers, { open })
  return g.ok ? null : new Response(g.why, { status: 403 })
}

/** Is `child` inside the folder `parent`? (a prefix test without the separator lets /app/wall-evil pass for /app/wall) */
export const inside = (child, parent) => resolve(child).startsWith(resolve(parent) + sep)
