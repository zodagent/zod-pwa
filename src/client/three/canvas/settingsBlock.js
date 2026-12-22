// A ```zod-settings block in a reply is not code to read: it is the settings the person asked about, as the same controls the Settings screen has
// (a switch, a choice, a field), drawn right in the chat. Changing one changes the setting, exactly as in Settings.

import { dirty, st } from './appState.js'
import { toggleTheme } from './chatActions.js'
import { rect } from './drawPrimitives.js'
import { G, V } from './shared.js'

const read = (c) => {
  const S = st.settings
  if (c.key === 'appearance') return S.theme
  if (c.key === 'colorTheme') return !S.cTheme || S.cTheme === 'zod' ? 'default' : S.cTheme
  if (c.key.includes('.')) return c.key.split('.').reduce((o, k) => o?.[k], S)
  return S[c.key]
}

const write = (c, v) => {
  const S = st.settings
  if (c.key === 'appearance') return toggleTheme(v)
  if (c.key === 'colorTheme') {
    S.cTheme = v === 'default' ? 'zod' : v
    G.applyLook()
  } else if (c.key.includes('.')) {
    const ks = c.key.split('.')
    const last = ks.pop()
    const o = ks.reduce((p, k) => (p[k] ||= {}), S)
    o[last] = v
  } else S[c.key] = v
  V.persist()
  dirty()
}

/** One control as the row the Settings screen draws for it. */
function rowOf(c) {
  const base = { l: c.title, d: c.hint }
  if (c.kind === 'toggle')
    return { ...base, t: 'toggle', get: () => read(c) === c.on, set: (on) => write(c, on ? c.on : c.off) }
  if (c.kind === 'text') return { ...base, t: 'input', key: c.key, ph: c.placeholder }
  if (c.kind === 'wallpaper') return { ...base, t: 'button', label: 'Browse', fn: () => G.openWall() }
  const opts = (c.options || c.tiles || []).map((o) => (typeof o === 'string' ? { value: o, label: o } : o))
  if (!opts.length) return { ...base, t: 'info' }
  const fallback = opts.find((o) => o.value === 'auto' || o.value === 'default') || opts[0]
  const label = (v) => (opts.find((o) => String(o.value) === String(v)) || fallback).label
  if (opts.length <= 4)
    return { ...base, t: 'seg', opts: opts.map((o) => [o.value, o.label]), get: () => read(c), set: (v) => write(c, v) }
  return {
    ...base,
    t: 'select',
    opts: opts.map((o) => o.label),
    get: () => label(read(c)),
    set: (lab) => write(c, opts.find((o) => o.label === lab)?.value),
  }
}

/** Draw the block's controls in a card. Returns { c, bottom } like drawCode, or null when the block is not readable (it is then shown as code). */
export function settingsBlock(b, X, c, width) {
  let controls
  try {
    controls = JSON.parse(b.text).controls
  } catch {
    return null
  }
  if (!Array.isArray(controls) || !controls.length) return null
  const rows = controls.map(rowOf)
  const top = c - 12
  const measured = V.dry
  V.dry = true
  const heights = rows.map((r, i) => G.setRow(r, X + 18, 0, width - 36, `zs${i}`))
  V.dry = measured
  const h = heights.reduce((a, n) => a + n, 0) + 8
  rect(X, top, width, h, '#1b1b1a', { r: 12, stroke: '#33332f' })
  let y = top + 4
  rows.forEach((r, i) => {
    G.setRow(r, X + 18, y, width - 36, `zs${Math.round(top)}${i}`)
    y += heights[i]
  })
  return { c: top + h + 20, bottom: top + h }
}
