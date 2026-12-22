// What the object knows about itself: where the window is, how it looks, what it holds. The window tells it (POST /flow/zod/ui);
// zod_self gives it to the agent, so Zod can see where the person is before it changes the look or opens a page.
import { registry } from '../server/capability/bridge.js'
import { statePath } from '../server/core/data-root.js'
import { readJson } from '../server/core/files.js'
import { appSettings } from '../server/core/settings.js'
import { listExtensions } from './extensions.js'

/** What the object knows about itself right now: where the window is, how it looks, what it holds. */
export function zodSelf() {
  const ui = readJson(statePath('ui.json'), null) // what the window last told us (POST /flow/zod/ui)
  const settings = appSettings()
  return {
    window: ui,
    look: { appearance: settings.appearance || settings.theme || 'auto', colorTheme: settings.colorTheme || 'default' },
    extensions: listExtensions().map((e) => ({ id: e.id, name: e.name, rev: e.rev })),
    capabilities: registry.list().length,
  }
}
