// The model's thinking, shown in the chat as markdown, quieter than the answer: dimmed and indented. While it thinks (no words yet) the last
// blocks of the thought are shown under "Thinking"; once it has answered, a quiet "Thought" line opens the whole thing (a very long one is cut at a block, with "Show all").
// It is the model's working, not the answer.

import { dirty, H_, st } from './appState.js'
import { drawMd } from './composerAndMarkdown.js'
import { text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { SP } from './rhythm.js'
import { V } from './shared.js'
import { fitHead, fitTail } from './thoughtFit.js'
import { fitWords } from './toolRunLine.js'

const DIM = 0.86 // how much of the answer's brightness a thought keeps
const INDENT = 20 // under the word "Thought": one left edge
const TAIL_H = 120 // the live tail of a thought that is still being written
const OPEN_H = 560 // an opened thought, before "Show all"

/** How tall a markdown text comes out at this width (measured, not drawn). */
function heightOf(src, w, fam) {
  const dry = V.dry
  V.dry = true
  const r = drawMd(src, 0, 0, w, fam, 0)
  V.dry = dry
  return r.bottom + 6
}

/** The thought as markdown, dimmed and indented, at (x, y). Returns where it ends. */
function drawThought(src, X, y, w, fam) {
  const ga = V.GA
  V.GA = ga * DIM
  const r = drawMd(src, X + INDENT, y, w - INDENT, fam, 0)
  V.GA = ga
  return r
}

/** While it is still thinking: the tail of the thought at (X, y). Returns the height used. */
export function thoughtTail(m, X, y, fam) {
  if (!m?.thought) return 0
  const w = V.TW
  const src = fitTail(String(m.thought).slice(-1800), TAIL_H, (s) => heightOf(s, w - INDENT, fam))
  const r = drawThought(src, X, y, w, fam)
  return r.bottom - y + 6
}

/** After it answered: "Thought" with a chevron; open, the whole thought. Returns the y below it. */
export function thoughtLine(m, X, c, fam) {
  if (!m?.thought) return c
  const id = `th${m.mid || m.ts}`,
    open = m.thoughtOpen != null ? !!m.thoughtOpen : st.settings.openDetails === true // the setting opens it; a click still flips it
  icon(open ? 'chevD' : 'chevR', X + 6, c + 2, 11, H_(id) ? '#d3d1cb' : '#8c8a84', 1.6)
  // folded, the line says what it was about: the thought's first words after the label
  const gist = open
      ? ''
      : String(m.thought)
          .slice(0, 400)
          .replace(/[#*`>_]/g, '')
          .replace(/\s+/g, ' ')
          .trim(),
    label = fitWords(gist ? `Thought  ·  ${gist}` : 'Thought', V.TW - 24, 12.5),
    wide = text(label, X + 20, c, { size: 12.5, color: H_(id) ? '#d3d1cb' : '#8c8a84' })
  hit(X, c - SP.fold / 2, wide + 30, SP.fold, id, () => {
    m.thoughtOpen = !open
    dirty()
  })
  c += SP.fold
  if (open) {
    const w = V.TW
    const inner = w - INDENT
    const part = m.thoughtAll
      ? { src: String(m.thought), cut: false }
      : fitHead(m.thought, OPEN_H, (s) => heightOf(s, inner, fam))
    const r = drawThought(part.src, X, c, w, fam)
    c = r.bottom + SP.gap + SP.fold / 2 // the next line's middle: a gap under the text, then half a line
    if (part.cut || m.thoughtAll) {
      const label = m.thoughtAll ? 'Show less' : 'Show all',
        lid = `${id}all`
      text(label, X + INDENT, c, { size: 12.5, weight: 600, color: H_(lid) ? '#a9c7ff' : '#7aa7ff' })
      hit(X + INDENT - 6, c - 12, 90, 24, lid, () => {
        m.thoughtAll = !m.thoughtAll
        dirty()
      })
      c += SP.fold
    }
  }
  return c
}
