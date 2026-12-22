// ── The window's language: which one is chosen (or the browser's), whether the window is mirrored, and what the page is told ─────────────────

import { dirty, st } from './appState.js'
import { MIR, setPageLanguage } from './bidi.js'
import { ZD } from './demoData.js'
import { setLanguage } from './i18n.js'

/** the language entry for what is chosen in Settings ('Automatic (browser)' follows the browser) */
function chosenLanguage() {
  const pick = st.settings.lang,
    by = (code) => ZD.langs.find((l) => l.code === code)
  return (
    ZD.langs.find((l) => l.native === pick || l.name === pick) ||
    by(String(navigator.language || 'en').slice(0, 2)) ||
    by('en')
  )
}

let seen
/** called every frame, cheap: when the chosen language changes, the window is mirrored (or put back) and everything is drawn again */
export function followLanguage() {
  const sig = `${st.settings.lang}|${navigator.language}`
  if (sig === seen) return
  seen = sig
  const l = chosenLanguage()
  setPageLanguage(l.code)
  setLanguage(l.code, l.name)
  if (MIR.on !== !!l.rtl) {
    MIR.on = !!l.rtl
    dirty()
  }
}
