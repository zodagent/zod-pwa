// ── The desktop window and the browser are two views of one app ───────────────────────────────────────────────────────────────
// The window's top bar has "Open in browser" (the window goes to the tray, the browser opens this server); the browser page has "Open in app"
// (the window comes back). Both talk to the same server, so nothing is lost either way. main.js sets `windowControls.show` when it has a window.
export const windowControls = { show: null, restart: null }

/**
 * GET /api/app/mode            { desktop }   is there a window to bring forward? (false for a plain web server)
 * POST /api/app/show-window    brings that window forward (only from this computer)
 * POST /api/app/restart        restarts the whole app, server and window (only from this computer, only an installed app)
 * @returns {Promise<object|null>} the answer, or null when the request is not one of these
 */
export async function appWindowRoute(seg, method, remote = false) {
  if (seg[1] === 'mode' && method === 'GET') return { desktop: !!windowControls.show }
  if (seg[1] === 'show-window' && method === 'POST') {
    if (remote || !windowControls.show) return { ok: false, error: 'There is no app window to open.' }
    windowControls.show()
    return { ok: true }
  }
  if (seg[1] === 'restart' && method === 'POST') {
    if (remote || !windowControls.restart) return { ok: false, error: 'This copy cannot restart itself.' }
    return windowControls.restart()
      ? { ok: true }
      : { ok: false, error: 'This copy is not an installed app, so it cannot start itself again.' }
  }
  return null
}
