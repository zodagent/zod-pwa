// The composer's dropdowns, all in the slash-command style: a list of rows (name, quiet description) above the box. A list can be searched
// by typing in the composer itself, walked with the arrow keys, and can keep itself open to go deeper (a folder inside a folder).

import { dirty, st } from './appState.js'
import { hit } from './hitRegions.js'
import { G, V } from './shared.js'
import { nextSel } from './suggestModel.js'

const ROWS = 8

/** Close the list and give back what was typed before it opened. */
export function closePick() {
  if (st.pick?.draft != null) st.input = st.pick.draft
  st.pick = null
  dirty()
}

/** The rows to show now: filtered by what is typed, scrolled so the highlighted one is in view. */
export function pickRows() {
  const p = st.pick
  if (!p) return []
  if (st.modal || (!p.search && st.input)) {
    if (!p.search) st.pick = null
    return []
  }
  const q = p.search ? st.input.trim().toLowerCase() : ''
  const all = q ? p.all.filter((r) => r.a.toLowerCase().includes(q) || r.b.toLowerCase().includes(q)) : p.all
  p.n = all.length
  if (!all.length && q) {
    p.view = []
    return [{ k: 'pick', a: `Nothing matches “${st.input.trim()}”`, b: '', on: false, fn: null, keep: true }]
  }
  p.sel = Math.min(Math.max(p.sel, 0), Math.max(0, all.length - 1))
  if (p.sel < p.off) p.off = p.sel
  if (p.sel >= p.off + ROWS) p.off = p.sel - ROWS + 1
  p.off = Math.min(p.off, Math.max(0, all.length - ROWS))
  p.view = all
  return all.slice(p.off, p.off + ROWS).map((r, i) => ({ ...r, abs: p.off + i, hot: p.off + i === p.sel }))
}

/** Arrow keys and Enter while a list is open; returns true when the key was used. */
export function pickKey(k) {
  const p = st.pick
  if (!p) return false
  pickRows()
  if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp'].includes(k)) {
    p.sel = nextSel(p.sel, k, p.view?.length || 0, ROWS) // the arrows wrap round, a page moves a window
    dirty()
    return true
  }
  if (k === 'Enter' || (k === 'Tab' && p.search)) {
    const r = p.view?.[p.sel]
    if (r) takeSugg(r)
    return true
  }
  return false
}

/** A row was clicked or chosen: a list row runs its action (and closes, unless it goes deeper); a command or mention fills the box. */
export function takeSugg(it) {
  if (it.k === 'pick') {
    if (!it.keep) closePick()
    it.fn?.()
  } else {
    st.input = it.ins
    st.kb = 'input'
    G.focusSink()
  }
  dirty()
}

/** The full-window catcher behind an open list: a click anywhere else closes it. */
export function pickBackdrop() {
  if (st.pick) hit(0, 0, V.W, V.H, 'pbd', closePick, { cur: 'default' })
}
