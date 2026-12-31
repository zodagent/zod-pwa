// Zod Agent — HTTP + WebSocket API client.
//
// Replaces the old `webview-bridge.js` RPC bridge. Per ARCHITECTURE-TARGET.md,
// local-hub.js is now a real Bun server that owns all application logic behind
// /api/* + /zod-chat; this module is the webview's ONLY way of
// reaching it — plain fetch()/WebSocket, same-machine loopback.
//
// It still exposes `window.zodDesktop` with the SAME method names the rest of
// the app already calls (runPage.js, settings.js, run-task.js,
// version-check.js, ...) so none of those call sites needed to change — only
// what happens underneath each call did. Bootstrapping needs exactly one
// native RPC call first (`window.zodDesktop.hubInfo()`, installed by
// electrobun-webview-bridge.js) to learn this server's port; every method
// installed below is real HTTP/WS.

import { createLogger } from '../../shared/logger.js'
import { connectRemoteLogger } from './remote-logger.js'

const log = createLogger('ApiClient')

function buildSurface(baseUrl) {
  return {
    ready: true,
    // This function IS `window.zodDesktop.reload` once assigned: it must not call itself, so it reloads the page directly.
    reload: () => {
      try {
        location.reload()
      } catch {}
      return Promise.resolve({ ok: true })
    },
    // where the chat stream connects (runtime/chat-client.js)
    chatInfo: () => Promise.resolve(JSON.stringify({ ok: true, url: baseUrl })),
  }
}

let installed = false

// a paired phone (or any caller not at this computer): the page hides what only the computer may do (vaults) and says so where it cannot work
function markRemote(info) {
  if (info?.remote) document.documentElement.dataset.remote = '1'
}

export async function initApiClient() {
  if (installed || typeof window === 'undefined') return

  let info

  // Browser mode: no Electrobun native bridge — discover server via /api/bootstrap
  if (!window.__electrobunWebviewId) {
    log.info('Browser mode detected — bootstrapping via /api/bootstrap')
    // The hub may still be coming up when the first attempt lands (page loads
    // before the server accepts connections). Retrying here instead of giving
    // up is what keeps the Connectors page from staying blank forever: a single
    // failed boot used to install nothing and never try again.
    for (let attempt = 1; attempt <= 8; attempt++) {
      try {
        // a daemon that takes the call and never answers must not hold the page for ever
        info = await Promise.race([
          fetch('/api/bootstrap').then((res) => res.json()),
          new Promise((_, no) => setTimeout(() => no(new Error('no answer in 5 s')), 5000)),
        ])
      } catch (e) {
        log.error(`initApiClient: /api/bootstrap failed (attempt ${attempt})`, e)
        info = null
      }
      if (info?.ok) break
      await new Promise((r) => setTimeout(r, 1000))
    }
    if (!info?.ok) {
      log.error('initApiClient: /api/bootstrap never became available')
      return
    }
    installed = true
    info.url = window.location.origin
    markRemote(info)
    window.zodDesktop = { ...(window.zodDesktop || {}), ...buildSurface(info.url) }
    window.__zodBrowserMode = true
    connectRemoteLogger(info.url)
    log.info('API client ready (browser mode):', info.url)
    window.dispatchEvent(new Event('zod:desktop-ready'))
    return
  }

  // Desktop mode: use Electrobun native RPC bridge. The bridge can take a moment to arrive (the native side starts the
  // hub and its port before the webview handshake), so wait for it, then poll hubInfo a few times rather than give up on
  // the first miss — a single early failure used to leave every server-backed surface (Connectors, the built-in
  // connectors, packs) empty for the whole session.
  await new Promise((/** @type {(v?: unknown) => void} */ resolve) => {
    if (window.zodDesktop?.hubInfo) return resolve()
    window.addEventListener('zod:bridge-ready', resolve, { once: true })
    setTimeout(resolve, 12000) // never block boot forever if the native bridge never comes up
  })

  if (!window.zodDesktop?.hubInfo) {
    log.error('initApiClient: native bridge never became available — desktop features unavailable')
    return
  }

  for (let attempt = 1; attempt <= 8; attempt++) {
    try {
      info = JSON.parse(await window.zodDesktop.hubInfo())
    } catch (e) {
      log.error(`initApiClient: hubInfo failed (attempt ${attempt})`, e)
      info = null
    }
    if (info?.ok && info.url) break
    await new Promise((r) => setTimeout(r, 750))
  }
  if (!info?.ok || !info.url) {
    log.error('initApiClient: hubInfo never returned a usable url', info)
    return
  }

  if (info.token) window.__zodWinToken = info.token
  if (info.tray) window.__zodTray = true // closing the window hides it to the tray (no goodbye splash)
  installed = true
  window.zodDesktop = { ...window.zodDesktop, ...buildSurface(info.url) }
  connectRemoteLogger(info.url)
  log.info('API client ready:', info.url)
  window.dispatchEvent(new Event('zod:desktop-ready'))
}
