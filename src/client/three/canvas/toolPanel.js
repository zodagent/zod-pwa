// The tool calls of one reply, drawn as ONE neat list: a row per step (what it did in a sentence, the model, how it went in a word, the time). A row opens in place to its own
// block (stepBlock.js: a diff, a terminal, a list of sub-steps, a before -> after, or the result in a sentence), then two quiet folds: Details and How it was decided.

import { dirty, H_, RUNNING, st } from './appState.js'
import { drawThumb, fitImage } from './chatImages.js'
import { sourceOf } from './decisionParse.js'
import { LABEL, verbColor } from './decisionRow.js'
import { mw, rect, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { MONO } from './renderCore.js'
import { SP } from './rhythm.js'
import { G, V } from './shared.js'
import { stepBlock } from './stepBlock.js'
import { byLine, groupModel, stepModel } from './stepModels.js'
import { inputOf } from './toolBodies.js'
import { plainBody } from './toolPlain.js'
import { foldSteps } from './toolSteps.js'
import { toolHeadline, toolVerb } from './toolWords.js'

export const fmtDur = (ms) => {
  const n = Math.round(Number(ms) || 0)
  if (!n) return ''
  if (n < 1000) return `${n}ms`
  if (n < 60000) return `${(n / 1000).toFixed(n < 10000 ? 1 : 0).replace(/\.0$/, '')}s`
  return `${Math.floor(n / 60000)}m ${Math.round((n % 60000) / 1000)}s`
}

export const toolFailed = (r) =>
  r.status === 'error' || (unfinished(r) && !RUNNING.has(st.sel) && r.status === 'running')

// a call is loading only while the server is answering its chat: one left 'running' by a run that died is interrupted, never loading for ever
const unfinished = (r) => r.status === 'running' || (!r.status && r.result == null)
export const toolRunning = (r) => unfinished(r) && RUNNING.has(st.sel)

/** The folded line of a set of rows: what was done in plain words, how many failed and how long it took. */
export const headlineOf = (list) =>
  toolHeadline(list, {
    bad: list.filter(toolFailed).length,
    ms: list.reduce((t, r) => t + (Number(r.durationMs) || 0), 0),
    fmt: fmtDur,
  })

/** A reply with a great many calls: one quiet line that shows or hides their panels (always drawn, so an open list can be closed again). Returns the y below it. */
export function manyToolsLine(m, X, c, key, open) {
  const nT = m.tools.filter((r) => toolVerb(r).kind !== 'decision').length,
    tl = `${headlineOf(m.tools)}  ·  ${open ? 'Hide' : 'Show'}`
  icon(open ? 'chevD' : 'chevR', X + 6, c + 2, 11, '#a3a19b', 1.6)
  text(tl, X + 20, c, { size: 12.5, color: H_(key) ? '#d3d1cb' : '#a3a19b' })
  hit(X, c - 11, mw(tl, 12.5) + 30, 22, key, () => {
    st.toolOpen ||= {}
    st.toolOpen[key] = !open
    dirty()
  })
  if (V.dry) st.navItems.push({ y: c, k: 't', t: `${nT} tool calls` })
  return c + 24
}

/** The lines gained and lost by a set of calls (a file edited twice: one line with the two together), or undefined when none changed a file. */
function sumStat(rows) {
  let add = 0,
    del = 0
  for (const r of rows) {
    const t = toolVerb(r).stat
    add += t?.add || 0
    del += t?.del || 0
  }
  return add || del ? { add, del } : undefined
}

/** The tool calls of one reply as one list. `c` is its top; returns its bottom. `idp` keys the hit areas. */
export function toolPanel(list, X0, W0, c, idp) {
  const RH = SP.step,
    anyOpen = st.settings.openDetails === true, // folded unless the person turned "show the details" on
    // the calls folded into steps: one line per call (the decisions that led to it folded under it), and the same call again and again as one line with a count
    entries = []
  for (const f of foldSteps(list, toolVerb)) {
    if (f.type === 'row') entries.push({ i: f.index, decisions: f.decisions, indent: 0 })
    else if (f.type === 'decided') entries.push({ decided: f, indent: 0 })
    else {
      const key = `${st.sel}|${idp}g${f.start}`,
        open = st.toolOpen[key] != null ? !!st.toolOpen[key] : anyOpen
      entries.push({ head: f, key, open, indent: 0 })
      if (open) for (const s of f.steps) entries.push({ i: s.tool, decisions: s.decisions, indent: SP.indent })
    }
  }
  const maxMs = Math.max(1, ...list.map((r) => Number(r.durationMs) || 0)),
    rows = entries.map((e) => {
      if (e.head) {
        const ms = e.head.steps.map((q) => list[q.tool])
        return {
          r: { name: 'group', durationMs: ms.reduce((t, x) => t + (Number(x.durationMs) || 0), 0) },
          head: true,
          count: e.head.count,
          tag: groupModel(ms), // one model, or how many when they differ
          tv: { verb: e.head.verb, subj: e.head.subj, mono: false, kind: 'group', stat: sumStat(ms) },
          open: e.open,
          bad: ms.some(toolFailed),
          run: ms.some(toolRunning),
          okey: e.key,
          hid: `${idp}g${e.head.start}`,
          indent: 0,
          h: RH,
        }
      }
      if (e.decided) {
        // decisions with no call after them (the reply being written): the line opens straight to its sentences
        const f = e.decided,
          ds = f.decisions.map((i) => list[i]),
          okey = `${st.sel}|${idp}d${f.decisions[0]}`,
          open = st.toolOpen[okey] != null ? !!st.toolOpen[okey] : anyOpen,
          body = open
            ? plainBody({ w: W0 - SP.indent - 12, okey, id: `${idp}d${f.decisions[0]}`, decisions: ds, whyOnly: true })
            : null
        return {
          r: { name: 'decided', durationMs: ds.reduce((t, x) => t + (Number(x.durationMs) || 0), 0) },
          tag: [...new Set(ds.map((d) => LABEL[sourceOf(d.args || {})]).filter(Boolean))].join(' · '), // who decided, before it is opened
          tv: { verb: f.verb, subj: '', mono: false, kind: 'group' },
          open,
          bad: ds.some(toolFailed),
          run: ds.some(toolRunning),
          okey,
          hid: `${idp}d${f.decisions[0]}`,
          indent: 0,
          body,
          h: RH + (body ? body.h + SP.gap : 0),
        }
      }
      const r = list[e.i],
        W = W0 - e.indent,
        tv = toolVerb(r),
        okey = `${st.sel}|${idp}${e.i}`,
        open = st.toolOpen[okey] != null ? !!st.toolOpen[okey] : anyOpen, // folded by default; a click opens one, the setting opens them all
        bad = toolFailed(r),
        run = toolRunning(r),
        bodyW = W - SP.indent - 12,
        body = open
          ? stepBlock({
              r,
              a: inputOf(r),
              tv,
              bad,
              run,
              w: bodyW,
              okey,
              id: `${idp}${e.i}`,
              decisions: (e.decisions || []).map((i) => list[i]),
              by: byLine(r),
            })
          : null,
        imgBox = open && r.image?.url ? fitImage(r.image.url, Math.min(bodyW, 460), 240) : null // a picture the tool returned (a screenshot), in its own proportions
      return {
        r,
        tv,
        count: e.count || 1,
        tag: stepModel(r), // the model that caused it, in its short name (none for an older chat)
        hid: `${idp}${e.i}`,
        indent: e.indent,
        open,
        bad,
        run,
        body,
        imgBox,
        okey,
        h: RH + (open ? body.h + (imgBox ? SP.gap + imgBox.h : 0) + SP.gap : 0),
      }
    }),
    H = rows.reduce((t, q) => t + q.h, 0)
  let y = c
  rows.forEach((q) => {
    const { r, tv, open, bad, run } = q,
      X = X0 + q.indent,
      W = W0 - q.indent,
      cy = y + RH / 2,
      id = q.hid,
      hv = H_(id)
    const vw = text(tv.verb, X + SP.indent, cy, { size: 13.5, color: verbColor(tv) })
    const dur = run ? '' : fmtDur(r.durationMs || (r.endedAt && r.startedAt ? r.endedAt - r.startedAt : 0))
    let right = X + W - 34 - (dur ? mw(dur, 12) + 64 : 0) - (r.image?.url ? 40 : 0)
    // how it went, in words (no dots): a loader while it runs, then "done" or "failed" in a quiet colour
    if (run) {
      text(G.brl('orbit'), right, cy, { size: 13, fam: MONO, color: '#e8b84a', align: 'r' })
      right -= 28
    } else {
      const word = bad ? 'failed' : 'done'
      text(word, right, cy, { size: 11.5, color: bad ? '#e5857d' : '#6fa886', align: 'r' })
      right -= mw(word, 11.5) + 14
    }
    if (q.tag) {
      // the model behind it, small and quiet, just before the time
      text(q.tag, right, cy, { size: 11.5, color: '#77756f', align: 'r' })
      right -= mw(q.tag, 11.5) + 12
    }
    if (q.count > 1) {
      // the same call again and again, as one line: how many times
      const chip = `×${q.count}`
      text(chip, right, cy, { size: 12, weight: 600, color: '#a3a19b', align: 'r' })
      right -= mw(chip, 12, 600) + 12
    }
    const st0 = /** @type {{ stat?: { add?: number, del?: number } }} */ (tv).stat,
      statW = st0 ? (st0.add ? mw(`+${st0.add}`, 12, 600) + 8 : 0) + (st0.del ? mw(`−${st0.del}`, 12, 600) + 8 : 0) : 0
    let subj = tv.subj
    while (
      subj.length > 4 &&
      mw(subj, 13.5, 500, tv.mono ? MONO : undefined) > right - (X + SP.indent + vw + 10) - statW
    )
      subj = subj.slice(0, -2)
    if (subj !== tv.subj) subj += '…'
    const sw = text(subj, X + SP.indent + vw + 10, cy, {
      size: 13.5,
      weight: 500,
      fam: tv.mono ? MONO : undefined,
      color: bad ? '#f0a9a4' : hv || open ? '#f1efe9' : '#cfcdc7',
    })
    if (st0) {
      // the lines a file gained and lost, in the colours of a diff
      let sx = X + SP.indent + vw + 10 + sw + 10
      if (st0.add) sx += text(`+${st0.add}`, sx, cy, { size: 12, weight: 600, color: '#6fd08a' }) + 8
      if (st0.del) text(`−${st0.del}`, sx, cy, { size: 12, weight: 600, color: '#e5857d' })
    }
    if (dur) {
      // a small bar says how long it took next to the slowest call
      const bw = Math.min(40, Math.max(4, Math.round(((Number(r.durationMs) || 0) / maxMs) * 40))) // never longer than its 40 px track (a row slower than the slowest call listed drew through its own time)
      text(dur, X + W - 34, cy, { size: 12, color: '#a3a19b', align: 'r' })
      rect(X + W - 34 - mw(dur, 12) - 12 - 40, cy - 1.5, 40, 3, '#262625')
      rect(X + W - 34 - mw(dur, 12) - 12 - 40, cy - 1.5, bw, 3, bad ? '#e5534b' : '#3fb97a', { opacity: 0.8 })
    }
    text(open ? '−' : '+', X + W - 14, cy, { size: 15, color: hv ? '#ffffff' : '#6f6d68', align: 'c', nb: 1 })
    hit(X, y, W, RH, id, () => {
      st.toolOpen[q.okey] = !open
      dirty()
    })
    // a screenshot or picture the tool returned: a small preview at the end of the row (a press opens it full size)
    if (r.image?.url) drawThumb(r.image, right + 4, cy - 12, 34, 24, `${id}t`, 6)
    if (run) dirty()
    if (open && q.body) q.body.draw(X + SP.indent, y + RH)
    if (open && q.imgBox)
      drawThumb(r.image, X + SP.indent, y + RH + q.body.h + SP.gap, q.imgBox.w, q.imgBox.h, `${id}p`, 12)
    y += q.h
  })
  return c + H
}
