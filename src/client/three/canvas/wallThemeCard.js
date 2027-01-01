// The wallpaper panel's colour card: the colours the current picture actually contains, as a strip and as Dark / Light variants. Picking a
// wallpaper applies these automatically (the matching lives in themes.js, G.wallThemeAuto); this card only shows the palette and lets the person
// switch the mode variant, turn matching off, or go back to Zod's own look. It is drawn inside the wallpaper panel block (chatPanels.js wallCard).

import { H_, st } from './appState.js'
import { mw, rect, text } from './drawPrimitives.js'
import { hit } from './hitRegions.js'
import { G } from './shared.js'
import { slider } from './uiControls.js'
import { wall } from './wallpaper.js'

// the seven theme colours and the share of the strip each gets (page, panel, deeper panel, text, main, second, accent)
const KEYS = ['b1', 'b2', 'b3', 'content', 'primary', 'secondary', 'accent']
const SHARE = [34, 14, 10, 12, 14, 9, 7]

function strip(x, y, w, h, pal) {
  if (!pal) return
  let sx = x
  KEYS.forEach((k, i) => {
    const hex = pal[k]
    if (!hex) return
    const bw = i === KEYS.length - 1 ? x + w - sx : Math.max(2, Math.round((w * SHARE[i]) / 100))
    rect(sx, y, bw, h, hex)
    sx += bw
  })
}

/** The Dark / Light preview rows: a label and the mode's palette strip; pressing applies that variant. */
function modeRows(x, y, w, pair, mode) {
  const rows = [
    ['dark', 'Dark', y],
    ['light', 'Light', y + 26],
  ]
  for (const [m, label, ry] of rows) {
    const active = mode === m
    text(label, x + 2, ry + 12, { size: 12.5, weight: active ? 700 : 500, color: active ? '#e8b84a' : '#8c8a84' })
    strip(x + 50, ry + 4, w - 52, 16, pair[m])
    hit(x - 4, ry - 2, w + 8, 24, `wtm${m}`, () => G.wallThemePick?.(m))
  }
  return 52
}

/** The card at (x, y) top-left and `w` wide. Returns the height it used. */
export function wallThemeCard(x, y, w) {
  const S = st.settings
  const pair = (wall.pal?.dark && wall.pal) || (S.wallPair?.dark && S.wallPair) || null
  const autoOn = S.wallAuto !== false
  const mode = G.themePalette?.()?.mode === 'light' ? 'light' : 'dark'

  if (!pair?.dark || !pair?.light) {
    rect(x - 10, y - 6, w + 20, 40, '#262523', { r: 12, stroke: '#3a3935' })
    text('Pick a picture and Zod matches its colours to it.', x + 2, y + 12, { size: 12.5, color: '#8c8a84' })
    text('The colours come straight from the picture.', x + 2, y + 28, { size: 11.5, color: '#6f6d68' })
    return 46
  }

  const H = 192
  rect(x - 10, y - 6, w + 20, H + 12, '#262523', { r: 12, stroke: '#3a3935' })

  // header + the auto switch at the right
  text('Colours from this picture', x + 2, y + 13, { size: 12.5, weight: 600, color: '#e3e1db' })
  const autoLabel = autoOn ? 'Auto-match · On' : 'Auto-match · Off'
  const aw = mw(autoLabel, 12, 600)
  text(autoLabel, x + w - 2, y + 13, {
    size: 12,
    weight: 600,
    color: autoOn ? '#3fb97a' : H_('wta') ? '#e3e1db' : '#8c8a84',
    align: 'r',
  })
  hit(x + w - aw - 10, y - 2, aw + 12, 22, 'wta', () => G.wallThemeToggle?.())

  // the named colours the extraction found, as a quiet line
  const names = (wall.pal?.shares || [])
    .slice(0, 3)
    .map((s) => s.name)
    .join(' · ')
  if (names) text(names, x + 2, y + 29, { size: 11.5, color: '#8c8a84', nb: 1 })

  // the palette as one strip
  strip(x + 2, y + 38, w - 4, 28, pair[mode])

  // the two modes: press a row to apply that variant and make Appearance follow it
  modeRows(x, y + 74, w, pair, mode)

  // the wallpaper blur, on the same 0..1 scale as Settings; the drag writes bgBlur and the pointer-up persists it
  const blur = Math.round((S.bgBlur || 0) * 100)
  text('Wallpaper blur', x + 2, y + 136, { size: 12.5, weight: 500, color: '#c9c7c0' })
  text(`${blur}%`, x + w - 2, y + 136, { size: 12, weight: 600, color: '#8c8a84', align: 'r' })
  slider(x + 8, y + 152, w - 16, S.bgBlur || 0, 0, 1, 'wtblur', 'bgBlur', S, 0.05)

  // back to Zod's own look
  const reset = 'Use Zod’s own colours'
  const rw = mw(reset, 12.5, 500)
  text(reset, x + 2, y + 182, { size: 12.5, weight: 500, color: H_('wtr') ? '#ffffff' : '#8c8a84' })
  if (H_('wtr')) rect(x + 2, y + 190, rw, 1, '#ffffff', { opacity: 0.6 })
  hit(x - 2, y + 170, rw + 12, 24, 'wtr', () => G.wallThemeReset?.())

  return H + 8
}
