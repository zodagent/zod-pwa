// A change in the look of a unified diff: a header (the file and its +N −M, or what changed in Zod), then the lines with a gutter of numbers, "-" lines on red and "+" lines on
// green, in monospace. Used for a file written or edited, for the files of the "Files changed" card, and for Zod's own edits (a setting, a name, a skill: old value -> new value).
// `diffBlock` measures and returns { h, draw(x, y) }.
import { st } from './appState.js'
import { copyButton, INK, moreLink } from './blocks.js'
import { rect, text } from './drawPrimitives.js'
import { splitPath } from './fileChanges.js'
import { MONO } from './renderCore.js'
import { SP } from './rhythm.js'
import { cutColumns } from './wideText.js'

const CAP = 14 // lines in view before "Show more"
const GUTTER = 40 // room for line numbers; narrower when no row has one

/** The wrapped lines of a diff, each with its sign and (when it has one) its number; a long line is cut into pieces and only the first carries them. */
function displayLines(rows, per) {
  const out = []
  for (const r of rows)
    for (const [i, piece] of cutColumns(r.s || ' ', per).entries()) out.push({ ...r, s: piece, cont: i > 0 })
  return out
}

/** The header: the file (name bright, folder muted) or the title, its copy button and its +N −M, drawn in the box at (x, y). */
function drawHead(o, x, y, w, head) {
  const f = o.path ? splitPath(o.path) : null,
    cy = y + head / 2
  let tx = x + SP.pad
  if (f) {
    tx += text(f.name, tx, cy, { size: 12.5, weight: 600, color: '#e3e1db', fam: MONO }) + 8
    if (f.dir) text(f.dir, tx, cy, { size: 12, color: INK.quiet, fam: MONO, raw: 1 })
  } else text(o.title, tx, cy, { size: 12.5, weight: 600, color: INK.soft })
  let rx = x + w - SP.pad
  if (o.path) {
    copyButton(o.path, `${o.id}cp`, rx - 8, cy)
    rx -= 30
  }
  if (o.del) rx -= text(`−${o.del}`, rx, cy, { size: 12, weight: 600, color: '#e5857d', align: 'r' }) + 10
  if (o.add) text(`+${o.add}`, rx, cy, { size: 12, weight: 600, color: '#6fd08a', align: 'r' })
}

/** One line of the diff: its tint, its number, its sign and its text. */
function drawLine(d, x, ry, w, gut) {
  const cy = ry + SP.line / 2
  if (d.sign === '-') rect(x + 4, ry, w - 8, SP.line, INK.delBg, { r: 3 })
  else if (d.sign === '+') rect(x + 4, ry, w - 8, SP.line, INK.addBg, { r: 3 })
  if (d.no != null && !d.cont) text(String(d.no), x + gut, cy, { size: 11.5, color: '#55534e', fam: MONO, align: 'r' })
  if (d.sign !== ' ' && !d.cont)
    text(d.sign === '-' ? '−' : d.sign, x + gut + 12, cy, {
      size: 12.5,
      fam: MONO,
      color: d.sign === '-' ? '#e5857d' : '#6fd08a',
    })
  const ink = d.dim ? INK.quiet : d.sign === '-' ? INK.del : d.sign === '+' ? INK.add : INK.soft
  text(d.s, x + gut + 26, cy, { size: 12.5, fam: MONO, color: ink, raw: 1 })
}

/**
 * @param {{ rows: { sign: string, s: string, no?: number, dim?: boolean }[], w: number, key: string, id: string, path?: string, title?: string, add?: number, del?: number, cap?: number }} o
 */
export function diffBlock(o) {
  const { rows, w, key, id } = o,
    gut = rows.some((r) => r.no != null) ? GUTTER : 8,
    shown = displayLines(rows, Math.max(12, Math.floor((w - gut - 28 - SP.pad) / 7.4))),
    all = !!st.toolOpen[key],
    cap = o.cap || CAP,
    lines = all ? shown : shown.slice(0, cap),
    hidden = shown.length - lines.length,
    head = o.path || o.title ? SP.fold + SP.unit : 0,
    more = shown.length > cap ? SP.fold : 0,
    h = head + SP.unit + lines.length * SP.line + SP.unit + more + (head ? 0 : SP.unit)
  return {
    h,
    draw(x, y) {
      rect(x, y, w, h, INK.box, { r: 6 })
      if (head) drawHead({ ...o, id }, x, y, w, head)
      lines.forEach((d, i) => {
        drawLine(d, x, y + head + SP.unit + i * SP.line, w, gut)
      })
      if (more)
        moreLink(
          all ? 'Show less' : `Show ${hidden} more ${hidden === 1 ? 'line' : 'lines'}`,
          key,
          `${id}sm`,
          x + SP.pad,
          y + h - more - SP.unit,
        )
    },
  }
}
