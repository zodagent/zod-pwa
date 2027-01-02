// The terminal-like and list-like blocks of an opened step: a command (a dark block with the "$ command" line, its exit code as a word at the right, its output below, capped with
// "Show more", and a copy button), a batch or script (one readable line per sub-step), and a plan (its program and what it answered). Each returns { h, draw(x, y) }.
import { st } from './appState.js'
import { batchSteps } from './batchSteps.js'
import { copyButton, INK, moreLink } from './blocks.js'
import { capLines, commandResult } from './commandOut.js'
import { mw, rect, text } from './drawPrimitives.js'
import { MONO } from './renderCore.js'
import { SP } from './rhythm.js'
import { SHELL_INK, shellTokens } from './shellInk.js'
import { outColor, planCode, planResult } from './toolBodies.js'
import { cutColumns, wrapColumns } from './wideText.js'

const OUT_CAP = 12 // lines of output in view before "Show more"
const per = (w) => Math.max(10, Math.floor(w / 7.4))

const PROMPT_CAP = 16 // lines of a very long command; the copy button has all of it
const capPrompt = (l) =>
  l.length > PROMPT_CAP ? [...l.slice(0, PROMPT_CAP), `… ${l.length - PROMPT_CAP} more lines`] : l

/** Draw a command line piece by piece, each in its colour; returns the quote still open for the next line. */
function drawShellLine(line, x, cy, quote = '') {
  const { parts, quote: q } = shellTokens(line, quote)
  let px = x
  for (const p of parts) px += text(p.t, px, cy, { size: 12.5, fam: MONO, color: SHELL_INK[p.k], raw: 1 })
  return q
}

/** @param {{ cmd: string, raw: any, parsed: any, bad: boolean, run: boolean, w: number, key: string, id: string, image?: string }} o */
export function commandBlock(o) {
  const { w, key, id, run } = o,
    res = commandResult(o.raw, o.parsed, o.bad),
    pad = SP.pad,
    prompt = capPrompt(
      String(o.cmd)
        .split('\n')
        .flatMap((l) => wrapColumns(l, per(w - pad * 2 - 110))),
    ),
    all = !!st.toolOpen[key],
    out = run ? [] : res.out ? res.out.split('\n').flatMap((l) => cutColumns(l, per(w - pad * 2))) : [],
    cap = capLines(out, OUT_CAP, all),
    empty = !run && !out.length,
    outH = run ? SP.line : empty ? SP.line : cap.shown.length * SP.line,
    more = cap.hidden || (all && out.length > OUT_CAP) ? SP.fold : 0,
    h = pad + prompt.length * SP.line + SP.gap + outH + (more ? more : 0) + pad - 2
  return {
    h,
    draw(x, y) {
      rect(x, y, w, h, res.failed ? INK.boxBad : INK.box, { r: 8, stroke: res.failed ? '#6a4742' : '#4d4c47' })
      let quote = ''
      prompt.forEach((ln, i) => {
        const cy = y + pad + i * SP.line + SP.line / 2
        if (i === 0) text('$', x + pad, cy, { size: 12.5, fam: MONO, color: '#8c8a84' })
        quote = drawShellLine(ln, x + pad + 16, cy, quote)
      })
      const cy0 = y + pad + SP.line / 2
      copyButton(o.cmd, `${id}cp`, x + w - pad - 8, cy0)
      // the row already says "failed": here only what it does not say, the exit code
      if (res.exit != null)
        text(res.word, x + w - pad - 30, cy0, {
          size: 12,
          fam: MONO,
          color: res.failed ? '#e5857d' : '#6fd08a',
          align: 'r',
        })
      const oy = y + pad + prompt.length * SP.line + SP.gap
      if (run) text('Running…', x + pad, oy + SP.line / 2, { size: 12.5, fam: MONO, color: INK.quiet })
      else if (empty) text('(no output)', x + pad, oy + SP.line / 2, { size: 12.5, fam: MONO, color: INK.quiet })
      else
        cap.shown.forEach((ln, i) => {
          text(ln, x + pad, oy + i * SP.line + SP.line / 2, {
            size: 12.5,
            fam: MONO,
            color: outColor(ln, false),
            raw: 1,
          })
        })
      if (more)
        moreLink(
          all ? 'Show less' : `Show ${cap.hidden} more ${cap.hidden === 1 ? 'line' : 'lines'}`,
          key,
          `${id}sm`,
          x + pad,
          y + h - more - 4,
        )
    },
  }
}

/** A text cut to fit `room` px at 13 px, with an ellipsis. */
function fitText(t, room) {
  let s = String(t)
  while (s.length > 4 && mw(s, 13) > room) s = `${s.slice(0, -2).trimEnd()}…`
  return s === t ? s : `${s}…`
}

/** @param {{ name: string, a: any, parsed: any, w: number }} o */
export function batchBlock(o) {
  const steps = batchSteps(o.name, o.a, o.parsed)
  if (!steps.length) return null
  return {
    h: steps.length * SP.fold,
    draw(x, y) {
      steps.forEach((s, i) => {
        const cy = y + i * SP.fold + SP.fold / 2,
          word = s.state === 'ok' ? 'ok' : s.state === 'failed' ? 'failed' : s.state === 'notrun' ? 'not run' : '',
          ink = s.state === 'failed' ? '#e5857d' : s.state === 'ok' ? INK.green : INK.quiet
        if (word) text(word, x + o.w, cy, { size: 11.5, color: ink, align: 'r' })
        let room = o.w - (word ? mw(word, 11.5) + 16 : 0)
        const w1 = text(fitText(s.text, room), x, cy, {
          size: 13,
          color: s.state === 'failed' ? INK.red : s.state === 'notrun' ? INK.quiet : INK.body,
        })
        room -= w1 + 10
        if (s.note && room > 40)
          text(fitText(s.note, room), x + w1 + 10, cy, {
            size: 12,
            color: s.state === 'failed' ? '#c9a09c' : INK.quiet,
          })
      })
    },
  }
}

/** The program of a plan in its box at (x, y), with its copy button and a "Show all" when it is cut. */
function drawPlanCode(o, code, cut, all, x, y, h) {
  const { w, key, id } = o
  rect(x, y, w, h, INK.box, { r: 6 })
  text('PLAN', x + SP.pad, y + SP.fold / 2 + 2, { size: 10.5, weight: 700, color: INK.quiet })
  copyButton(String(o.a?.code || ''), `${id}cp`, x + w - SP.pad - 8, y + SP.fold / 2 + 2)
  code.forEach((segs, k) => {
    let cx = x + SP.pad
    const cy = y + SP.fold + k * SP.line + SP.line / 2
    for (const [t, col] of segs) {
      text(t, cx, cy, { size: 12.5, fam: MONO, color: col })
      cx += mw(t, 12.5, 400, MONO)
    }
  })
  if (cut || all) moreLink(all ? 'Show less' : 'Show all', key, `${id}sm`, x + w - SP.pad - 80, y + 2)
}

/** What the plan answered, in its box at (x, y). */
function drawPlanResult(res, w, x, y, h) {
  rect(x, y, w, h, res.bad ? INK.boxBad : INK.box, { r: 6 })
  text(res.head.toUpperCase(), x + SP.pad, y + SP.fold / 2 + 2, {
    size: 10.5,
    weight: 700,
    color: res.bad ? '#b98a86' : INK.quiet,
  })
  res.lines.forEach((ln, k) => {
    text(ln.t, x + SP.pad, y + SP.fold + k * SP.line + SP.line / 2, { size: 12.5, fam: MONO, color: ln.c })
  })
}

/** @param {{ a: any, raw: any, bad: boolean, run: boolean, w: number, key: string, id: string }} o */
export function planBlock(o) {
  const { w, key } = o,
    pad = SP.pad,
    all = !!st.toolOpen[key],
    lim = { all, cut: { n: 0 } },
    code = planCode(o.a?.code, w - pad * 2, all ? 100000 : 14, lim),
    res = planResult(o.raw, o.bad, o.run, w - pad * 2, lim),
    codeH = SP.fold + code.length * SP.line + pad,
    resH = SP.fold + res.lines.length * SP.line + pad
  return {
    h: codeH + SP.gap + resH,
    draw(x, y) {
      drawPlanCode(o, code, lim.cut.n > 0, all, x, y, codeH)
      drawPlanResult(res, w, x, y + codeH + SP.gap, resH)
    },
  }
}
