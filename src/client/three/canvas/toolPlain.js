// What an opened step shows, in plain words and nothing else by default:
//   With  folder ~/Downloads · task “list the files”         (what it was given, only what its sentence does not already say)
//   14 files in ~/Downloads                                    (what came back, or why it failed, in red)
//   Details ›                                                  (the raw input and output, as labelled rows)
//   How it was decided ›                                       (one sentence per decision; its numbers behind "More")
// Each fold is closed until pressed, and pressing one never opens another. Layout and drawing are one pass here: `plainBody` measures and returns a block that draws itself.

import { dirty, H_, st } from './appState.js'
import { decisionDetails, plainDecision } from './decisionParse.js'
import { srcInk } from './decisionRow.js'
import { disc, mw, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { drawKv, kvLayout } from './toolKv.js'
import { clip, givenLine, resultText } from './toolPlainText.js'
import { mergeDecisions } from './toolSteps.js'
import { wrap } from './uiControls.js'

const MUTED = '#8c8a84',
  SOFT = '#a3a19b',
  BODY = '#cfcdc7',
  RED = '#f0a9a4',
  LH = 19, // one line of text
  FOLD = 26 // one fold line

/** A fold line: a small chevron and a muted word, opens on a press. Returns nothing; `st.toolOpen[key]` holds open or shut. */
function foldLine(label, key, id, x, y) {
  const open = !!st.toolOpen[key],
    hv = H_(id)
  icon(open ? 'chevD' : 'chevR', x + 5, y, 10, hv ? '#d3d1cb' : MUTED, 1.6)
  text(label, x + 18, y, { size: 12.5, color: hv ? '#d3d1cb' : MUTED })
  hit(x, y - 12, mw(label, 12.5) + 34, 24, id, () => {
    st.toolOpen[key] = !open
    dirty()
  })
}

/** What came back, cut at three lines with a Show more; a failure says why in red, a running step says so. */
function resultPart(o, add) {
  const { r, bad, run, w, okey, id, raw, parsed } = o
  const body = run
      ? 'Working…'
      : bad
        ? clip(String(r.detail || r.error || r.result || 'The call failed.').replace(/^Error:\s*/i, ''), 600)
        : resultText(raw, parsed),
    allKey = `${okey}|all`,
    showAll = !!st.toolOpen[allKey]
  let lines = wrap(clip(body, 900), w - 8, 13)
  const cut = lines.length > 3
  if (cut && !showAll) lines = [...lines.slice(0, 2), `${lines[2].replace(/…$/, '')}…`]
  add(lines.length * LH + 2, (x, y) => {
    lines.forEach((ln, i) => {
      text(ln, x, y + i * LH, { size: 13, color: bad ? RED : run ? MUTED : BODY, raw: 1 })
    })
  })
  if (cut) add(FOLD - 6, (x, y) => foldLine(showAll ? 'Show less' : 'Show more', allKey, `${id}sm`, x, y + 4))
}

/** The raw input and output, behind a fold. */
function detailsPart(o, add) {
  const { a, bad, run, w, okey, id, parsed } = o,
    detKey = `${okey}|det`,
    given = a && Object.keys(a).length ? a : null
  if (run || !(given || parsed)) return
  add(FOLD, (x, y) => foldLine('Details', detKey, `${id}dt`, x, y + 6))
  if (!st.toolOpen[detKey]) return
  const lim = { all: false, cut: { n: 0 } },
    inKv = kvLayout(given, w - 24, 'Nothing was given', lim),
    outKv = parsed ? kvLayout(parsed, w - 24, 'Nothing came back', lim) : null
  add(inKv.h + 14 + (outKv ? outKv.h + 14 : 0), (x, y) => {
    const key = { key: SOFT, val: (row) => ({ color: row.dim ? SOFT : BODY }) }
    drawKv(inKv, x + 18, y + 6, key)
    if (outKv) drawKv(outKv, x + 18, y + inKv.h + 20, { ...key, key: bad ? '#b98a86' : SOFT })
  })
}

/** How it was decided: one sentence per decision (a repeated one with its count), the numbers behind "More". */
function whyPart(o, add) {
  const { w, okey, id, decisions, whyOnly } = o,
    whyKey = `${okey}|why`,
    moreKey = `${okey}|wm`
  if (!decisions?.length) return
  if (!whyOnly) add(FOLD, (x, y) => foldLine('How it was decided', whyKey, `${id}wy`, x, y + 6))
  if (!whyOnly && !st.toolOpen[whyKey]) return
  const merged = mergeDecisions(
      decisions.map((_, i) => i),
      (i) => ({ kind: 'decision', verb: plainDecision(decisions[i].args || {}).text, subj: '' }),
    ),
    more = !!st.toolOpen[moreKey],
    rows = merged.map((m) => {
      const args = decisions[m.i].args || {},
        p = plainDecision(args)
      return { p, count: m.count, ls: wrap(p.text, w - 44, 12.5), more: decisionDetails(args) }
    })
  for (const q of rows)
    add(q.ls.length * LH + (more ? q.more.length * LH : 0) + 3, (x, y) => {
      disc(x + 24, y + 7, 2.5, srcInk(q.p.src) || MUTED)
      q.ls.forEach((ln, i) => {
        text(ln, x + 36, y + 7 + i * LH, { size: 12.5, color: SOFT })
      })
      if (q.count > 1) text(`×${q.count}`, x + w - 12, y + 7, { size: 12, weight: 600, color: MUTED, align: 'r' })
      if (more)
        q.more.forEach((ln, i) => {
          text(clip(ln, 90), x + 36, y + 7 + (q.ls.length + i) * LH, { size: 12, color: MUTED, raw: 1 })
        })
    })
  if (rows.some((q) => q.more.length))
    add(FOLD - 4, (x, y) => foldLine(more ? 'Less' : 'More', moreKey, `${id}wm`, x + 18, y + 4))
}

/**
 * A step's open body, laid out: { h, draw(x, y) }. `whyOnly`: just the decisions, with no fold (a line of decisions that ends in no call). `foldOnly`: no result or details
 * (a command, a script or an edit keeps its own box), just the models line and the decisions fold. `by`: "Chosen by jev-1.16, written by deepseek-v4.1-flash-1214".
 * @param {{ r?: any, a?: any, said?: string, bad?: boolean, run?: boolean, w: number, lim?: any, okey: string, id: string, raw?: string, parsed?: any, decisions?: any[], whyOnly?: boolean, foldOnly?: boolean, by?: string }} o
 */
export function plainBody(o) {
  const parts = []
  const add = (h, draw) => parts.push({ h, draw })
  if (!o.whyOnly && !o.foldOnly) {
    const given = givenLine(o.a, o.said)
    if (given) add(LH, (x, y) => text(`With  ${given}`, x, y, { size: 12.5, color: MUTED, raw: 1 }))
    resultPart(o, add)
  }
  if (o.by && !o.whyOnly) add(LH, (x, y) => text(o.by, x, y, { size: 12, color: MUTED }))
  if (!o.whyOnly && !o.foldOnly) detailsPart(o, add)
  whyPart(o, add)
  return {
    h: parts.reduce((t, q) => t + q.h, 0),
    draw(x, y) {
      let yy = y
      for (const q of parts) {
        q.draw(x, yy + 8)
        yy += q.h
      }
    },
  }
}
