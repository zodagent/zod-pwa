import { ownWindow } from './origin-guard.js'

// Browser windows are already checked by origin-guard. Server-to-server calls
// (a program calling the app) have none of these markers.
export const fromWindow = (headers) =>
  !!(headers?.get('sec-fetch-mode') || headers?.get('sec-fetch-site') || headers?.get('origin'))

/** The owner window, or an explicitly allowed local server call, never a remote caller. */
export function trustedLocalOwner(req, url, remote, { internal = false } = {}) {
  if (remote) return false
  if (ownWindow(req?.headers, url)) return true
  return internal && !fromWindow(req?.headers)
}
