import { dirty, st } from './appState.js'
import { toast } from './chatActions.js'
import { store } from './renderCore.js'
import { G } from './shared.js'

/* =====================================================================
   SETTINGS — full page (opened from Settings in the sidebar, palette or menus)
   Sticky section chips, wallpaper strips on the sides, sections of rows.
   ===================================================================== */
export const SERIF = 'Georgia,"Times New Roman",serif',
  GOLD = '#e8b84a'

Object.assign(
  st.settings,
  {
    pattern: 'none',
    bgBlur: 0,
    serif: false,
    motion: 'system',
    lang: 'Automatic (browser)',
    respLang: 'Automatic (reply in the language I write in)',
    browserCtl: true,
    voice: true,
    dictModel: '',
    apiKey: '',
    provider: 'openrouter.ai',
  },
  store.get('settings', {}),
)

st.setSc = 0

st.setMax = 0

st.confirm = null

st.field = null

export function reduced() {
  const m = st.settings.motion
  return m === 'on' || (m === 'system' && window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)
}

export function confirmAct(key, fn) {
  if (st.confirm && st.confirm.key === key && performance.now() - st.confirm.t < 4000) {
    st.confirm = null
    fn()
  } else {
    st.confirm = { key, t: performance.now() }
    toast('Click again to confirm')
    setTimeout(dirty, 4100)
    dirty()
  }
}

Object.assign(G, { GOLD, SERIF, confirmAct, reduced })
