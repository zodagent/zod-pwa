// The Chrome extension's side of the server: /api/browser (status, pairing token, the extension's folder and one-call setup) and the
// /zod-browser WebSocket the extension connects to. One browser per computer: the agent uses it (the Browser control switch and approvals
// decide), and the pairing token is the computer's, kept in the private config folder.

import { daemonApi } from './daemon-routes.js'

/** /api/browser/...: returns a Response-like { json, status, zip } or null when the call is not one of these. */
export async function browserApi({ method, seg, body, remote, version, address }) {
  if (seg[0] === 'daemon') return daemonApi({ method, seg, remote }) // the Zod daemon (hub/daemon-routes.js), asked through the same hub branch
  if (remote) return { json: { ok: false, error: 'the browser pairing is for the computer Zod runs on' }, status: 403 }
  const bb = await import('../agent/browser.js')
  if (method === 'POST' && seg[1] === 'token') return { json: { ok: true, token: bb.newToken() } }
  // the extension: its zip, and the one-call setup (writes the folder, opens Chrome and the folder); then who this app is, for the extension to find it
  const ex = await import('../agent/browser-ext.js')
  const out = await ex.extensionRoute({ method, seg, body })
  if (out) return out
  if (method === 'GET' && seg[1] === 'hello')
    return {
      json: {
        ok: true,
        app: 'zod',
        version,
        extensionVersion: ex.extensionVersion(),
        enabled: bb.enabled(),
        connected: bb.connected(),
      },
    }
  if (method === 'GET')
    return {
      json: {
        ok: true,
        ...bb.status(),
        token: bb.token(),
        address,
        extension: ex.ensureExtensionFolder().path,
        extensionVersion: ex.extensionVersion(),
        installedBrowsers: ex.installedBrowsers().map(({ id, name }) => ({ id, name })),
      },
    }
  return null
}

/** The extension's WebSocket: this computer only, signed with the pairing token. Returns a Response to refuse, or null to upgrade. */
export async function browserSocketCheck(url, remote) {
  if (remote) return new Response('the browser extension can only connect from this computer', { status: 403 })
  const bb = await import('../agent/browser.js')
  if (url.searchParams.get('token') !== bb.token()) return new Response('wrong pairing token', { status: 401 })
  return null
}

/** Socket events for a connection whose data.kind is 'browser'. */
export const browserSocket = {
  open: (ws) => void import('../agent/browser.js').then((b) => b.attach(ws)),
  message: (ws, data) => void import('../agent/browser.js').then((b) => b.onMessage(ws, data)),
  close: (ws) => void import('../agent/browser.js').then((b) => b.detach(ws)),
}
