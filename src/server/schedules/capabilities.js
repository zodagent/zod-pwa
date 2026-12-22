// ── Every capability, in a process that has no chat ──────────────────────────────────────────────────────────────────────────────
// A chat builds its tools when it starts, and that is when they enter the capability registry. A routine runs from the scheduler, with
// no chat, so a script routine builds the same tool lists itself (the app's own, the reach tools, every part's, every connected MCP
// server's) with the dependencies a headless run has: no window to ask or draw in, no chat queue. A tool that needs one
// of those says so when a script calls it, which is the honest answer for a run nobody is watching.

import { registerSaved } from '../../zod/extensions.js'
import { registry } from '../capability/bridge.js'
import { registerAppCapabilities } from './app-capabilities.js'
import { registerRoutineFolderCapabilities } from './routine-folder-capabilities.js'
import { registerRoutineTools } from './routine-hooks.js'

/** Put every capability into the registry (again: connectors come and go). Safe to call before every run. */
export async function refreshCapabilities() {
  const [{ coreTools }, { governTools }] = await Promise.all([
    import('../agent/core-tools.js'),
    import('../capability/declared.js'),
  ])
  governTools(coreTools())
  try {
    const { connectorHooks } = await import('../connectors/server.js')
    governTools(connectorHooks.agent() || [])
  } catch {
    /* a part whose tools cannot be built is not offered to a script */
  }
  registerSaved() // the extensions the object holds, callable as code.<id>
  registerAppCapabilities(registry) // zod.app: settings (the wallpaper, the theme, the model), folders and their settings, chats, the bell
  registerRoutineFolderCapabilities(registry) // zod.routines: folders, read, save, switch, remove, undo
  registerRoutineTools(registry) // the tools of the routines that are on
}

/**
 * The registry as complete as a process with no chat can make it, WITHOUT replacing what a chat already built with the real window and
 * queue: only when the app's own families are missing (a fresh process an outside agent connected to), build them headless.
 */
export async function ensureCapabilities() {
  if (!registry.get('app.settings_get')) await refreshCapabilities()
}
