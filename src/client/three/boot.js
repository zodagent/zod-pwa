// ── Boot: the three.js client ────────────────────────────────────────────────────────────────────────────────────────────────────────
// The page is one canvas. Before it draws, the window learns where the server is (installHubFetch: in a browser the page is served by
// the hub itself, in the desktop window it is views:// and the address comes from the native bridge), the API client installs
// window.zodDesktop, and the chat stream connects. Then canvasApp.js builds the scene.
import './splashLogo.js' // the splash's own logo, before anything else loads
import { initApiClient } from '../runtime/api-client.js'
import { maybeInstallBrowserHub } from '../runtime/browser-hub/install.js'
import { initChatClient } from '../runtime/chat-client.js'
import { installHubFetch } from '../runtime/hub.js'
import { installRemoteLogger } from '../runtime/remote-logger.js'
import { startSplashGate } from './splashGate.js'

// The code is here (three.js too: this module imports it), so the "Could not load Zod" notice in index.html is not for this page: from now on a wait is a wait for the
// daemon, and the splash says so. If the files came late and the notice is already up, the splash is put back.
window.__zodCode = 1
if (window.__zbootFail) {
  const z = document.getElementById('zboot')
  if (z) {
    z.innerHTML = window.__zbootHTML || ''
    window.__zboot?.(z)
  }
}

// An installable app: a page served over http(s) (the desktop window is views:// and has no service worker) registers the worker that lets it
// open its shell with no server. A failed registration changes nothing.
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol))
  navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {})

// no Zod server to talk to (GitHub Pages, a plain static server): the page answers its own requests from the browser
await maybeInstallBrowserHub()
startSplashGate() // the splash looks for the daemon and does the setup itself while something is missing; with all in place it does nothing
installRemoteLogger()
installHubFetch()
await initApiClient()
initChatClient()
await import('./canvasApp.js')
