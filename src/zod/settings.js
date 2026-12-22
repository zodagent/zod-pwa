// One door for changing a setting: the agent's app_set_setting and the /flow/zod/setting route both come here, so the saved
// document and every open window agree. `patch` tells the windows (state_patch.settings); the canvas restyles at once.
import { updateSettings } from '../server/core/settings.js'

/** @param {string} key a top-level settings key, like colorTheme  @param {any} value  @param {{ patch?: (p: object) => void }} [opts] */
export function setSetting(key, value, { patch } = {}) {
  const k = String(key || '')
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(k)) throw new Error('a setting key is letters and digits')
  updateSettings((cur) => ({ ...cur, [k]: value }))
  patch?.({ settings: { [k]: value } })
  return { key: k, value }
}
