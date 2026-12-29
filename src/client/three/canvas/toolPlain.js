// What an opened step shows, calm and in this order (every gap is SP.gap, every height a multiple of 4):
//   the step's own block   (the result in a sentence; or a diff, a terminal, a list of sub-steps, a before -> after: see stepBlock.js)
//   Chosen by jev-1.16, written by deepseek-v4.1-flash-1214        (which model caused it)
//   > Details                the raw input and output
//   > How it was decided     one sentence per decision; its numbers behind "More"
// Each fold is closed until pressed, and pressing one never opens another. `plainBody` measures and returns a block: { h, draw(x, y) }; y is its top.
import { st } from './appState.js'
import { foldLine, INK, moreLink } from './blocks.js'
import { decisionDetails, plainDecision } from './decisionParse.js'
import { LABEL, srcInk } from './decisionRow.js'
import { mw, rect, text } from './drawPrimitives.js'
import { MONO } from './renderCore.js'
import { SP } from './rhythm.js'
import { drawKv, kvLayout } from './toolKv.js'
import { fmtDur } from './toolPanel.js'
import { clip, gistOf, resultText } from './toolPlainText.js'
import { mergeDecisions } from './toolSteps.js'
import { wrap } from './uiControls.js'
import { cutColumns } from './wideText.js'

/** What came back, in words, cut at three lines with a Show more; a failure says why in red, a running step says so. */
function resultPart(o, parts) {
  const { r, bad, run, w, okey, id, raw, parsed } = o,
    allKey = `${okey}|all`,
    showAll = !!st.toolOpen[allKey],
    body = run
      ? 'Working…'
      : bad
        ? clip(String(r.detail || r.error || r.result || 'The call failed.').replace(/^Error:\s*/i, ''), 600)
        : o.gist
          ? gistOf(raw, parsed)
          : resultText(raw, parsed)
  let lines = wrap(clip(body, 900), w - 8, 13)
  const cut = lines.length > 3
  if (cut && !showAll) lines = [...lines.slice(0, 2), `${lines[2].replace(/…$/, '')}…`]
  parts.push({
    h: lines.length * SP.line,
    draw: (x, y) =>
      lines.forEach((ln, i) => {
        text(ln, x, y + i * SP.line + SP.line / 2, {
          size: 13,
          color: bad ? INK.red : run ? INK.muted : INK.body,
          raw: 1,
        })
      }),
  })
  if (cut)
    parts.push({ h: SP.fold, draw: (x, y) => moreLink(showAll ? 'Show less' : 'Show more', allKey, `${id}sm`, x, y) })
}

/** The raw input and output, behind a fold: labelled rows, or (a batch) the JSON as it came, in monospace, cut with a Show more. */
function detailsPart(o, parts) {
  const { a, bad, run, w, okey, id, parsed } = o,
    key = `${okey}|det`,
    given = a && Object.keys(a).length ? a : null
  if (run || o.noDetails || !(given || parsed)) return
  parts.push({ h: SP.fold, draw: (x, y) => foldLine('Details', key, `${id}dt`, x, y) })
  if (!st.toolOpen[key]) return
  if (o.json) {
    const rawKey = `${okey}|raw`,
      all = !!st.toolOpen[rawKey],
      src = JSON.stringify({ steps: given?.steps, ...(parsed ? { result: parsed } : {}) }, null, 2) || '',
      lines = src.split('\n').flatMap((l) => cutColumns(l, Math.max(16, Math.floor((w - 40) / 7.4)))),
      shown = all ? lines : lines.slice(0, 10),
      more = lines.length > 10
    parts.push({
      h: shown.length * SP.line + SP.pad + (more ? SP.fold : 0),
      draw: (x, y) => {
        rect(x + 18, y, w - 18, shown.length * SP.line + SP.pad, INK.box, { r: 6 })
        shown.forEach((ln, i) => {
          text(ln, x + 18 + SP.pad, y + SP.pad / 2 + i * SP.line + SP.line / 2, {
            size: 12,
            fam: MONO,
            color: INK.soft,
            raw: 1,
          })
        })
        if (more)
          moreLink(
            all ? 'Show less' : `Show ${lines.length - 10} more lines`,
            rawKey,
            `${id}rw`,
            x + 18,
            y + shown.length * SP.line + SP.pad,
          )
      },
    })
    return
  }
  const lim = { all: false, cut: { n: 0 } },
    inKv = kvLayout(given, w - 40, 'Nothing was given', lim),
    outKv = parsed ? kvLayout(parsed, w - 40, 'Nothing came back', lim) : null
  parts.push({
    h: inKv.h + (outKv ? SP.gap + outKv.h : 0),
    draw: (x, y) => {
      const ink = { key: INK.soft, val: (row) => ({ color: row.dim ? INK.soft : INK.body }) }
      drawKv(inKv, x + 18, y + 12, ink)
      if (outKv) drawKv(outKv, x + 18, y + inKv.h + SP.gap + 12, { ...ink, key: bad ? '#b98a86' : INK.soft })
    },
  })
}

/** How it was decided: one sentence per decision (a repeated one with its count), the numbers behind "More". */
function whyPart(o, parts) {
  const { w, okey, id, decisions, whyOnly } = o,
    whyKey = `${okey}|why`,
    moreKey = `${okey}|wm`
  if (!decisions?.length) return
  if (!whyOnly) parts.push({ h: SP.fold, draw: (x, y) => foldLine('How it was decided', whyKey, `${id}wy`, x, y) })
  if (!whyOnly && !st.toolOpen[whyKey]) return
  const merged = mergeDecisions(
      decisions.map((_, i) => i),
      (i) => ({ kind: 'decision', verb: plainDecision(decisions[i].args || {}).text, subj: '' }),
    ),
    more = !!st.toolOpen[moreKey],
    base = merged.map((m) => {
      const args = decisions[m.i].args || {},
        p = plainDecision(args),
        ms = [m.i, ...m.also].reduce((t, i) => t + (Number(decisions[i].durationMs) || 0), 0)
      return { p, count: m.count, ms: fmtDur(ms), name: LABEL[p.src] || 'Zod', more: decisionDetails(args) }
    }),
    // three aligned columns, no boxes: who decided (its name in its hue), what it decided, and at the right how many times and how long
    tail = (q) => `${q.count > 1 ? `×${q.count}  ` : ''}${q.ms}`,
    nameW = Math.max(0, ...base.map((q) => mw(q.name, 12, 600))) + 14,
    tailW = Math.max(0, ...base.map((q) => mw(tail(q), 12))) + 8,
    rows = base.map((q) => ({ ...q, ls: wrap(q.p.text, Math.max(80, w - 44 - nameW - tailW), 12.5) }))
  for (const q of rows)
    parts.push({
      h: q.ls.length * SP.line + (more ? q.more.length * SP.line : 0),
      draw: (x, y) => {
        text(q.name, x + 18, y + SP.line / 2, { size: 12, weight: 600, color: srcInk(q.p.src) || INK.muted, nb: 1 })
        q.ls.forEach((ln, i) => {
          text(ln, x + 18 + nameW, y + i * SP.line + SP.line / 2, { size: 12.5, color: INK.soft })
        })
        if (tail(q).trim())
          text(tail(q), x + w - 12, y + SP.line / 2, { size: 12, color: INK.muted, align: 'r', nb: 1 })
        if (more)
          q.more.forEach((ln, i) => {
            text(clip(ln, 90), x + 18 + nameW, y + (q.ls.length + i) * SP.line + SP.line / 2, {
              size: 12,
              color: INK.muted,
              raw: 1,
            })
          })
      },
    })
  if (rows.some((q) => q.more.length))
    parts.push({ h: SP.fold, draw: (x, y) => foldLine(more ? 'Less' : 'More', moreKey, `${id}wm`, x + 18, y) })
}

/**
 * A step's open body, laid out: { h, draw(x, y) }. `lead`: blocks the step brings itself (a diff, a terminal, a list), drawn first; without one the result is a sentence.
 * `whyOnly`: just the decisions, no fold (a line of decisions that ends in no call). `noDetails`: no Details fold (the lead block already shows it all).
 * `json`: Details shows the raw JSON in monospace. `gist`: the result is a web page or a search, said in one line. `by`: "Chosen by jev-1.16, written by deepseek-v4.1-flash-1214".
 * @param {{ r?: any, a?: any, bad?: boolean, run?: boolean, w: number, okey: string, id: string, raw?: any, parsed?: any, decisions?: any[], whyOnly?: boolean, noDetails?: boolean, json?: boolean, gist?: boolean, by?: string, lead?: { h: number, draw: (x: number, y: number) => void }[] }} o
 */
export function plainBody(o) {
  const parts = []
  if (!o.whyOnly) {
    for (const b of o.lead || []) parts.push(b)
    if (!o.lead?.length) resultPart(o, parts)
    if (o.by) parts.push({ h: SP.line, draw: (x, y) => text(o.by, x, y + SP.line / 2, { size: 12, color: INK.muted }) })
    detailsPart(o, parts)
  }
  whyPart(o, parts)
  return stack(parts)
}

/** Blocks one under another, SP.gap / 2 apart: one block. */
export function stack(parts) {
  return {
    h: parts.reduce((t, q, i) => t + q.h + (i ? SP.gap / 2 : 0), 0),
    draw(x, y) {
      let yy = y
      for (const q of parts) {
        q.draw(x, yy)
        yy += q.h + SP.gap / 2
      }
    },
  }
}

/** What came back (or why it failed, in red) as a block of its own, for a step whose own block shows something else. */
export function resultBlock(o) {
  const parts = []
  resultPart(o, parts)
  return stack(parts)
}
