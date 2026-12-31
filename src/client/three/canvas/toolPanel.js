// The tool calls of one reply, drawn as ONE neat list: a row per step (what it did in a sentence, the model, how it went in a word, the time). A row opens in place to its own
// block (stepBlock.js: a diff, a terminal, a list of sub-steps, a before -> after, or the result in a sentence), then two quiet folds: Details and How it was decided.

import { dirty, H_, RUNNING, st } from './appState.js'
import { drawThumb, fitImage } from './chatImages.js'
import { sourceOf } from './decisionParse.js'
import { LABEL } from './decisionRow.js'
import { mw, rect, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { MONO } from './renderCore.js'
import { SP } from './rhythm.js'
import { G, V } from './shared.js'
import { stepBlock } from './stepBlock.js'
import { byLine, groupModel, stepModel } from './stepModels.js'
import { stepStopped } from './stepStopped.js'
import { inputOf } from './toolBodies.js'
import { plainBody } from './toolPlain.js'
import { foldSteps } from './toolSteps.js'
import { stopButton, stoppable } from './toolStop.js'
import { headlineParts, toolVerb } from './toolWords.js'

const CARD_PAD = 12

export const fmtDur = (ms) => {
  const n = Math.round(Number(ms) || 0)
  if (!n) return ''
  if (n < 1000) return `${n}ms`
  if (n < 60000) return `${(n / 1000).toFixed(n < 10000 ? 1 : 0).replace(/\.0$/, '')}s`
  return `${Math.floor(n / 60000)}m ${Math.round((n % 60000) / 1000)}s`
}

export const toolFailed = (r) =>
  !stepStopped(r) && // the person's own doing is not a failure
  (r.status === 'error' || (unfinished(r) && !RUNNING.has(st.sel) && r.status === 'running'))

// a call is loading only while the server is answering its chat: one left 'running' by a run that died is interrupted, never loading for ever
const unfinished = (r) => r.status === 'running' || (!r.status && r.result == null)
/** The word for a call that did not go well: it was refused, it was cut off (the run ended with it still going), or it failed. */
const stateWord = (r) =>
  /denied|blocked|refused|rejected/i.test(String(r.status || r.error || ''))
    ? 'denied'
    : unfinished(r) && r.status === 'running'
      ? 'interrupted'
      : 'failed'
export const toolRunning = (r) => unfinished(r) && RUNNING.has(st.sel)

/** The folded line of a set of rows: what was done in plain words, how many failed and how long it took. */
/** Is any call of this set still going? (Its headline then says what is being done, with a clock.) */
export const toolsLive = (list) => list.some(toolRunning)

/** The braille loader at the left of a headline while its calls work (the clock in the headline moves, so it keeps drawing). */
export function liveMark(x, y) {
  text(G.brl('orbit'), x, y, { size: 13, fam: MONO, color: '#e8b84a', align: 'c', nb: 1 })
  dirty()
}

// what a running call is doing, as Claude Code says it ("Running a command", "Reading a.js")
const DOING = {
  command: () => 'Running a command',
  file: (v) => `Reading ${v.subj}`.trim(),
  edit: (v) => `Editing ${v.subj}`.trim(),
  search: () => 'Searching',
  page: () => 'Fetching a page',
  plan: () => 'Running a plan',
}
function liveHeadline(list) {
  const going = list.filter(toolRunning),
    v = toolVerb(going[0]),
    what = (DOING[v.kind] || (() => 'Working'))(v),
    since = Math.min(...going.map((r) => Number(r.startedAt) || Infinity)),
    clock = Number.isFinite(since) ? fmtDur(Date.now() - since) : ''
  return `${what}${going.length > 1 ? ` +${going.length - 1}` : ''}${clock ? `  ·  ${clock}` : ''}`
}

/** The headline of a set of calls in its parts: { main, bad, time } (toolRunLine.js draws them). */
export const headlineBits = (list) =>
  toolsLive(list)
    ? { main: liveHeadline(list), bad: '', time: '' }
    : headlineParts(list, {
        bad: list.filter(toolFailed).length,
        ms: list.reduce((t, r) => t + (Number(r.durationMs) || 0), 0),
        fmt: fmtDur,
      })
const headlineOf = (list) => Object.values(headlineBits(list)).filter(Boolean).join('  ·  ')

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
  const cardX = X0
  const cardW = W0
  const bare = foldSteps(list, toolVerb).every((f) => f.type === 'decided') // only decisions: one quiet line, no card
  if (!bare) X0 += CARD_PAD // the rows sit inside a quiet card, a hairline between them (like a terminal's list of steps)
  if (!bare) W0 -= CARD_PAD * 2
  const RH = SP.step,
    anyOpen = st.settings.openDetails === true, // folded unless the person turned "show the details" on
    // the calls folded into steps: one line per call (the decisions that led to it folded under it), and the same call again and again as one line with a count
    entries = []
  for (const f of foldSteps(list, toolVerb)) {
    if (f.type === 'row') entries.push({ i: f.index, decisions: f.decisions, indent: 0 })
    else if (f.type === 'decided') entries.push({ decided: f })
    else {
      const key = `${st.sel}|${idp}g${f.start}`,
        open = st.toolOpen[key] != null ? !!st.toolOpen[key] : anyOpen
      entries.push({ head: f, key, open, indent: 0 })
      if (open) for (const s of f.steps) entries.push({ i: s.tool, decisions: s.decisions, indent: SP.indent })
    }
  }
  if (!entries.length) return c
  const rows = entries.map((e) => {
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
          halted: ms.some(stepStopped),
          stops: stoppable(ms, toolRunning), // folded or open, its button stops every call of it that is going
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
        halted: stepStopped(r),
        stops: stoppable([r], toolRunning),
        body,
        imgBox,
        okey,
        h: RH + (open ? body.h + (imgBox ? SP.gap + imgBox.h : 0) + SP.gap : 0),
      }
    }),
    H = rows.reduce((t, q) => t + q.h, 0)
  // the card: a thin border, the page's own dark inside, a hairline between the steps
  if (!bare) rect(cardX, c, cardW, H, '#5a5954', { r: 10 }) // a mid grey: the theme turns it into a line that shows on its own panel in every theme, dark or light
  if (!bare) rect(cardX + 1, c + 1, cardW - 2, H - 2, '#222221', { r: 9 })
  let y = c
  rows.forEach((q, n) => {
    const { r, tv, open, bad, run } = q,
      X = X0 + q.indent,
      W = W0 - q.indent,
      cy = y + RH / 2,
      id = q.hid,
      hv = H_(id)
    if (!bare && n > 0 && q.indent === 0) rect(cardX + 1, y, cardW - 2, 1, '#46453f')
    // the verb is quiet ("Ran", "Read"), the subject (the command, the file) is the line; a chevron right after it says it opens
    const vw = text(tv.verb, X + 2, cy, { size: 13.5, color: hv || open ? '#cfcdc7' : '#a3a19b' })
    // how it went at the right end: a loader while it runs, "failed" in red; a finished call says nothing (its time and model show when the pointer is on it or it is open)
    let right = X + W - 4
    if (run) {
      text(G.brl('orbit'), right, cy, { size: 13, fam: MONO, color: '#e8b84a', align: 'r' })
      right -= 26
    } else if (bad) {
      const word = stateWord(r)
      text(word, right, cy, { size: 11.5, color: '#e5857d', align: 'r' })
      right -= mw(word, 11.5) + 12
    } else if (q.halted) {
      text('stopped', right, cy, { size: 11.5, color: '#a3a19b', align: 'r' })
      right -= mw('stopped', 11.5) + 12
    } else {
      // finished well: a small tick in the theme's "done" green, so every state has a mark (working, done, failed, interrupted, denied)
      icon('check', right - 6, cy, 13, '#4ec27a', 1.8)
      right -= 24
    }
    const stopX = q.stops?.length ? Math.min(right, X + W - 30) - 20 : 0 // its button goes on top of the row's own press, so it is drawn after it
    if (stopX) right = stopX - 10
    const dur = run ? '' : fmtDur(r.durationMs || (r.endedAt && r.startedAt ? r.endedAt - r.startedAt : 0))
    if (!run && !bad && (hv || open)) {
      // on the pointer or open only: a resting row's line is its words, not the same model name again and again down the list
      const extra = [q.tag, dur].filter(Boolean).join(' · ')
      if (extra) {
        text(extra, right, cy, { size: 11.5, color: hv || open ? '#a3a19b' : '#8c8a84', align: 'r' })
        right -= mw(extra, 11.5) + 12
      }
    }
    if (q.count > 1) {
      // the same call again and again, as one line: how many times
      const chip = `×${q.count}`
      text(chip, right, cy, { size: 12, weight: 600, color: '#a3a19b', align: 'r' })
      right -= mw(chip, 12, 600) + 12
    }
    // the picture the tool returned, as a preview at the row's end: its own room is taken first, so it never sits on the tag, the count or the state mark
    const hasImg = !!r.image?.url
    const thumbX = hasImg ? right - 34 : 0
    if (hasImg) right = thumbX - 8
    const st0 = /** @type {{ stat?: { add?: number, del?: number } }} */ (tv).stat,
      statW = st0 ? (st0.add ? mw(`+${st0.add}`, 12, 600) + 8 : 0) + (st0.del ? mw(`−${st0.del}`, 12, 600) + 8 : 0) : 0
    let subj = tv.subj
    const room = right - (X + 2 + vw + 10) - statW - 22 // (22: the chevron after it)
    while (subj.length > 4 && mw(subj, 13.5, 500, tv.mono ? MONO : undefined) > room) subj = subj.slice(0, -2)
    if (subj !== tv.subj) subj += '…'
    const sw = text(subj, X + 2 + vw + 8, cy, {
      size: 13.5,
      weight: 500,
      fam: tv.mono ? MONO : undefined,
      color: hv || open ? '#f1efe9' : '#e3e1db', // a failed step says so in its one red word at the right, never in red all along
    })
    let sx = X + 2 + vw + 8 + sw + 8
    if (st0) {
      // the lines a file gained and lost, in the colours of a diff
      if (st0.add) sx += text(`+${st0.add}`, sx, cy, { size: 12, weight: 600, color: '#6fd08a' }) + 8
      if (st0.del) sx += text(`−${st0.del}`, sx, cy, { size: 12, weight: 600, color: '#e5857d' }) + 8
    }
    icon(open ? 'chevD' : 'chevR', sx + 5, cy + 0.5, 11, hv || open ? '#e3e1db' : '#a3a19b', 1.6)
    hit(X, y, W, RH, id, () => {
      st.toolOpen[q.okey] = !open
      dirty()
    })
    if (stopX) stopButton(q.stops, stopX + 10, cy, `${id}s`)
    // a screenshot or picture the tool returned: a small preview at the end of the row (a press opens it full size)
    if (hasImg) drawThumb(r.image, thumbX, cy - 12, 34, 24, `${id}t`, 6)
    if (run) dirty()
    if (open && q.body) q.body.draw(X + SP.indent, y + RH)
    if (open && q.imgBox)
      drawThumb(r.image, X + SP.indent, y + RH + q.body.h + SP.gap, q.imgBox.w, q.imgBox.h, `${id}p`, 12)
    y += q.h
  })
  return c + H
}
