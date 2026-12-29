// "Files changed", under the words of a reply that changed files: one quiet line ("3 files changed +42 −7") that opens to the list (the file with its folder muted, what was done
// to it, +N −M); a file opens to its diff, and a small button copies its path. Derived only from the reply's own tool rows (fileChanges.js). Draws at (X, y) and returns the height used.
import { dirty, H_, st } from './appState.js'
import { copyButton, INK } from './blocks.js'
import { diffBlock } from './diffBlock.js'
import { mw, text } from './drawPrimitives.js'
import { filesWord, splitPath, summarize } from './fileChanges.js'
import { hit, icon } from './hitRegions.js'
import { MONO } from './renderCore.js'
import { SP } from './rhythm.js'

const ROW = 28
const STATUS = {
  created: ['created', INK.green],
  wrote: ['wrote', INK.green],
  edited: ['edited', INK.soft],
  deleted: ['deleted', '#e5857d'],
  moved: ['moved', INK.muted],
}

/** One file of the list: its name and folder, what was done, +N −M and a copy button; opened, its diff under it. Returns the height it took. */
function fileRow(f, rid, fk, X, ry, W) {
  const fo = !!st.toolOpen[fk],
    p = splitPath(f.path),
    [word, ink] = STATUS[f.status] || ['', INK.muted],
    mid = ry + ROW / 2
  icon(fo ? 'chevD' : 'chevR', X + 24, mid, 10, H_(rid) ? '#d3d1cb' : INK.quiet, 1.6)
  let fx = X + 38
  fx += text(p.name, fx, mid, { size: 13, weight: 500, fam: MONO, color: H_(rid) || fo ? '#f1efe9' : INK.body }) + 8
  if (p.dir) text(p.dir, fx, mid, { size: 12, fam: MONO, color: INK.quiet, raw: 1 })
  let rx = X + W - 34
  if (f.del) rx -= text(`−${f.del}`, rx, mid, { size: 12, weight: 600, color: '#e5857d', align: 'r' }) + 8
  if (f.add) rx -= text(`+${f.add}`, rx, mid, { size: 12, weight: 600, color: '#6fd08a', align: 'r' }) + 12
  if (word) text(word, rx, mid, { size: 11.5, color: ink, align: 'r' })
  copyButton(f.path, `${rid}cp`, X + W - 12, mid)
  if (!f.rows.length) return ROW
  hit(X + 16, ry, W - 64, ROW, rid, () => {
    st.toolOpen[fk] = !fo
    dirty()
  })
  if (!fo) return ROW
  const d = diffBlock({ rows: f.rows, w: W - 38 - 12, key: `${fk}|all`, id: `${rid}d`, add: f.add, del: f.del })
  d.draw(X + 38, ry + ROW + SP.unit)
  return ROW + d.h + SP.unit + SP.gap
}

/** @param {any} m the reply @param {number} X left @param {number} y top @param {number} W width */
export function changesCard(m, X, y, W) {
  const sum = summarize(m?.tools)
  if (!sum.files.length) return 0
  const key = `${st.sel}|chg|${m.mid || m.ts}`,
    open = st.toolOpen[key] != null ? !!st.toolOpen[key] : st.settings.openDetails === true,
    id = `chg${m.mid || m.ts}`,
    hv = H_(id),
    cy = y + SP.gap + SP.fold / 2,
    label = filesWord(sum.files.length)
  icon(open ? 'chevD' : 'chevR', X + 6, cy, 11, hv ? '#d3d1cb' : INK.muted, 1.6)
  let x = X + 20
  x += text(label, x, cy, { size: 12.5, color: hv ? '#d3d1cb' : INK.soft }) + 10
  if (sum.add) x += text(`+${sum.add}`, x, cy, { size: 12, weight: 600, color: '#6fd08a' }) + 8
  if (sum.del) text(`−${sum.del}`, x, cy, { size: 12, weight: 600, color: '#e5857d' })
  hit(X, y + SP.gap, mw(label, 12.5) + 90, SP.fold, id, () => {
    st.toolOpen[key] = !open
    dirty()
  })
  let h = SP.gap + SP.fold
  if (!open) return h + SP.gap
  sum.files.forEach((f, i) => {
    h += fileRow(f, `${id}f${i}`, `${key}|f${i}`, X, y + h, W)
  })
  return h + SP.gap
}
