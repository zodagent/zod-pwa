// ── The window's way to the hub ───────────────────────────────────────────────────────────────────────────────────────
// In a browser the app is served by the hub itself, so '/api/...' is same-origin. In the desktop window the page is `views://...` and
// the hub's address is learned once from the native bridge (hubInfo). installHubFetch() makes plain fetch('/api/...') (and /flow,
// /plugins, /sdk, /zwall...) reach the hub in both, so every page and every plugin can just fetch a path.
let base = ''
let ready = null
// the desktop window's secret from the native side (hubInfo): every call to the hub carries it, because on Windows and macOS the page's
// own requests have no Origin the hub could recognise (origin-guard.js)
const winToken = () => (typeof window !== 'undefined' && window.__zodWinToken) || ''

async function discover() {
  if (typeof location === 'undefined' || location.protocol.startsWith('http')) return ''
  for (let i = 0; i < 100; i++) {
    // up to ~10 s for the native bridge to come up
    const h = window.zodDesktop?.hubInfo
    if (h) {
      try {
        const r = await h()
        const j = typeof r === 'string' ? JSON.parse(r) : r
        if (j?.token) window.__zodWinToken = j.token
        if (j?.tray) window.__zodTray = true
        if (j?.url) return j.url.replace(/\/$/, '')
      } catch {
        /* try again */
      }
    }
    await new Promise((r) => setTimeout(r, 100))
  }
  return ''
}

function whenHub() {
  ready ||= discover().then((b) => {
    base = b
  })
  return ready
}

const HUB_PATH = /^\/(api|flow|plugins|sdk|zwall|zwall-asset|zod-|mcp\b)/
export function installHubFetch() {
  if (typeof window === 'undefined' || window.__zodHubFetch || location.protocol.startsWith('http')) return
  window.__zodHubFetch = true
  const real = window.fetch.bind(window)
  const withToken = (init) => {
    const tok = winToken()
    if (!tok) return init
    const h = new Headers(init?.headers || undefined)
    h.set('x-zod-window', tok)
    return { ...(init || {}), headers: h }
  }
  // @ts-expect-error the page's fetch is replaced on purpose: the hub's own paths are answered here, every other call goes on to the real fetch
  window.fetch = async (input, init) => {
    if (typeof input === 'string' && HUB_PATH.test(input)) {
      await whenHub()
      return real(base + input, withToken(init))
    }
    // an absolute call to the hub's own address (the API client, the logger, the wallpaper probe)
    if (
      typeof input === 'string' &&
      (input.startsWith('http://127.0.0.1:') ||
        input.startsWith('http://localhost:') ||
        input.startsWith('http://[::1]:'))
    ) {
      await whenHub()
      if (base && input.startsWith(base)) return real(input, withToken(init))
    }
    return real(input, init)
  }
}
