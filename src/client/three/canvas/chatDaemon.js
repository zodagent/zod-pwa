// The Computer and Chrome card: how the daemon on this computer and the Chrome extension stand, and the next step as plain buttons. A card of its own, not a
// settings group: the plug beside the bell opens it. It is live (the daemon is asked again every few seconds while it is shown).

import { dirty } from './appState.js'
import { copyText } from './chatActions.js'
import { plain } from './chatAsk.js'
import { activityBlock } from './chatDaemonActivity.js'
import { headline, hintLine } from './chatMin.js'
import { text } from './drawPrimitives.js'
import { inlineField } from './inlineField.js'
import { daemonActivityWords, daemonView } from './settingsDaemon.js'
import { G } from './shared.js'

const code = { v: '' } // the pairing code being typed

/** One setup step: a tick when done, an arrow on the one that is next, then (until it is done) what it is and its command, which copies when pressed. Returns its height. */
function stepLines(x, y, w, s, i) {
  const mark = s.done ? '✓' : s.current ? '→' : s.optional ? '·' : '○'
  const color = s.done ? '#4ec27a' : s.current ? '#e8b84a' : undefined
  let h = hintLine(x, y, w, [{ label: `${mark} ${i + 1}. ${s.title}`, color, on: s.current }], `dms${i}`)
  if (s.done) return h
  h += hintLine(x, y + h, w, [{ label: s.detail, dim: true }], `dmt${i}`)
  const copy = () => copyText(s.cmd)
  return (
    h +
    hintLine(
      x,
      y + h,
      w,
      [
        { label: s.cmd, fn: copy },
        { label: 'Copy', on: s.current, fn: copy },
      ],
      `dmx${i}`,
    ) +
    6
  )
}

export function daemonCard(_b, X, c, width) {
  return plain(X, c, width, (x, y, w) => {
    const v = daemonView()
    let yy = y + headline(x, y, w, v.badge.title, v.badge.color)
    if (v.allSet) {
      v.rows.forEach((r, i) => {
        yy += hintLine(x, yy, w, [{ label: `${r.l}: ${r.value}`, color: r.valueColor }], `dmr${i}`)
        if (r.d) yy += hintLine(x, yy, w, [{ label: r.d, dim: true }], `dmd${i}`)
      })
    } else {
      v.steps.forEach((st, i) => {
        yy += stepLines(x, yy, w, st, i)
      })
    }
    if (v.activity) yy += activityBlock(x, yy + 4, w, v.activity) + 4
    if (v.needsCode) {
      text('Pairing code', x, yy + 13, { size: 12.5, color: '#8c8a84' })
      inlineField(x + 90, yy, 190, code, 'v', 'dmc', { placeholder: 'from zod-daemon pair' })
      code.onEnter = () => {
        const t = code.v
        code.v = ''
        if (String(t).trim()) void v.pair(t)
        dirty()
      }
      yy += hintLine(x + 292, yy, w - 292, [{ label: 'Connect', on: true, fn: () => code.onEnter() }], 'dmk') + 6
    }
    yy += hintLine(
      x,
      yy,
      w,
      v.acts.map((a) => ({ label: a.label, fn: a.fn, color: a.danger ? '#e5534b' : undefined })),
      'dma',
    )
    return yy - y
  })
}

/** The card in words, for the model (chatUiNotes.js): the headline and each line with its detail. */
G.daemonSummary = () => {
  const v = daemonView()
  const state = `${v.badge.title}. ${v.rows.map((r) => `${r.l}: ${r.value}${r.d ? ` (${r.d})` : ''}`).join('; ')}`
  return v.activity ? `${state} ${daemonActivityWords()}` : state
}
