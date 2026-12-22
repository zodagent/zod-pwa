// Zod Agent — Electrobun native bootstrap bridge.
// Runs inside every page of the desktop window (this is the framework's own
// view preload — see electrobun.config.ts `views.mainview.entrypoint`).
//
// Per ARCHITECTURE-TARGET.md this is now the ONLY thing that uses Electrobun's
// RPC channel: a single `hubInfo` call so the page can discover local-hub.js's
// dynamically-chosen port. Every other app-logic method that used
// to live on `window.zodDesktop` here (storageRead, runTool, chatStart, MCP,
// background agents, updater, wallpaper caching, ...) is gone — the full
// HTTP+WS surface is built by src/runtime/webview/api-client.js once it has
// fetched hubInfo, not by this file.

import Electrobun, { Electroview } from 'electrobun/view'

// electrobun's framework preload defines `window.__electrobun` (and the RPC
// socket port). This script can execute BEFORE that preload has run, so we
// must wait for it instead of constructing Electroview synchronously — its
// constructor dereferences `window.__electrobun` and would otherwise throw at
// module load, blanking the whole app (the bundle aborts, #app stays x-cloak).
function buildBridge() {
  const rpc = Electroview.defineRPC({
    maxRequestTime: 6e5,
    handlers: { requests: {}, messages: {} },
  })
  const electrobun = new Electrobun.Electroview({ rpc })

  window.zodDesktop = {
    ...(window.zodDesktop || {}),
    hubInfo: () => electrobun.rpc.request.hubInfo({}),
    // the top bar's "Open in browser": the window goes to the tray and the browser shows the same app
    openInBrowser: () => electrobun.rpc.request.openInBrowser({}),
    winMinimize: () => electrobun.rpc.request.winMinimize({}),
    winMaximize: () => electrobun.rpc.request.winMaximize({}),
    winUnmaximize: () => electrobun.rpc.request.winUnmaximize({}),
    winToggleMaximize: () => electrobun.rpc.request.winToggleMaximize({}),
    winClose: () => electrobun.rpc.request.winClose({}),
    winIsMaximized: () => electrobun.rpc.request.winIsMaximized({}),
    winGetPosition: () => electrobun.rpc.request.winGetPosition({}),
    winSetPosition: (p) => electrobun.rpc.request.winSetPosition(p),
    winGetFrame: () => electrobun.rpc.request.winGetFrame({}),
    winSetFrame: (f) => electrobun.rpc.request.winSetFrame(f),
  }
  window.dispatchEvent(new Event('zod:bridge-ready'))
}

function startBridge() {
  if (window.__electrobun) {
    try {
      buildBridge()
    } catch (e) {
      console.error('[desktop] native bridge init failed', e)
    }
    return
  }
  setTimeout(startBridge, 50)
}

startBridge()
