// The list above the message box, drawn the same for the / commands, the @ mentions and the pickers: one row each, three aligned columns (the name, a quiet
// hint, what kind of thing it is at the right), the highlighted row softly lit, the letters you typed brighter, and one line of keys at the foot.
import { fuzzyIdx } from '../../../shared/fuzzy.js'
import { H_, st } from './appState.js'
import { mw, rect, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { MONO, SANS } from './renderCore.js'
import { sgSet, typedQuery } from './suggest.js'
import { columns, fit, SG_ROWS } from './suggestModel.js'

const NAME = 14,
  SMALL = 12.5

/** @param {{ cl: number, cw2: number, top: number, extra: number, sg: any[] }} g  @param {(it: any) => void} take */
export function drawSugg(g, take) {
  const { cl, cw2, top, extra, sg } = g,
    x0 = cl + 26,
    right = cl + cw2 - 26,
    inner = right - x0,
    _fam = (it) => (it.k === 'cmd' ? MONO : SANS),
    cols = columns(sg, inner, {
      name: (s) => mw(s, NAME, 400, sg[0]?.k === 'cmd' ? MONO : SANS),
      kind: (s) => mw(s, SMALL),
    })
  rect(cl + 16, top + extra - 5, cw2 - 32, 1, '#3d3c39')
  // the pointer moving onto a row makes it the highlighted one (a still pointer under a list does not fight the keys)
  const moved = st.mouse[0] !== st.sgMx || st.mouse[1] !== st.sgMy
  sg.forEach((it, i) => {
    drawRow(g, it, i, cols, moved, take)
  })
  st.sgMx = st.mouse[0]
  st.sgMy = st.mouse[1]
  drawFoot(g, x0, right)
}

/** One row: the highlight, the name (the letters you typed brighter), the hint, the kind at the right. */
function drawRow(g, it, i, cols, moved, take) {
  const { cl, cw2, top } = g,
    x0 = cl + 26,
    right = cl + cw2 - 26,
    yy = top + 8 + i * 30,
    id = `sg${i}`,
    p = cols.parts[i],
    f = it.k === 'cmd' ? MONO : SANS
  if (moved && H_(id) && it.abs != null) sgSet(it.abs) // the pointer moving onto a row makes it the highlighted one
  if (it.hot) {
    rect(cl + 12, yy + 2, cw2 - 24, 26, '#ffffff', { r: 7, opacity: 0.055 }) // the one Enter takes: softly lit
    rect(cl + 12, yy + 8, 2, 14, '#e8b84a')
  }
  const name = fit((s) => mw(s, NAME, 400, f), p.name, cols.nameW, p.kind === 'file' ? 'middle' : 'end')
  text(name, x0, yy + 15, { size: NAME, color: it.hot ? '#f1efe9' : '#d3d1cb', fam: f })
  for (const k of fuzzyIdx(typedQuery(), p.name.replace(/^[/@]/, '')))
    if (name[k + 1] && name[k + 1] !== '…')
      text(name[k + 1], x0 + mw(name.slice(0, k + 1), NAME, 400, f), yy + 15, {
        size: NAME,
        weight: 700,
        color: '#ffffff',
        fam: f,
      })
  if (p.hint && cols.hintW > 40)
    text(
      fit((s) => mw(s, SMALL), p.hint, cols.hintW, p.kind === 'file' ? 'middle' : 'end'),
      x0 + cols.hintX,
      yy + 15,
      { size: SMALL, color: '#7d7b75' },
    )
  if (p.kind) text(p.kind, right, yy + 15, { size: SMALL, color: '#6f6d68', align: 'r' })
  if (it.on) icon('check', right - 4, yy + 15, 14, '#4ec27a', 2)
  hit(cl + 8, yy, cw2 - 16, 30, id, () => take(it))
}

/** The foot: the keys, and where the highlight is in a long list. */
function drawFoot(g, x0, right) {
  const fy = g.top + 8 + g.sg.length * 30 + 9,
    n = st.pick ? st.pick.n || g.sg.length : st.sgn || g.sg.length,
    at = (st.pick ? st.pick.sel : st.sgi || 0) + 1
  text('↑↓ move   ↵ choose   esc close', x0, fy, { size: 11.5, color: '#5f5d58' })
  if (n > SG_ROWS) text(`${at} of ${n}`, right, fy, { size: 11.5, color: '#77756f', align: 'r' })
}
