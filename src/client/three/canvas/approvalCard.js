// The card for something the agent wants to do that needs the person's OK (a file write, a command): what it wants, and Allow / Deny, or the
// choices it offers. The server waits for the answer (two minutes, then it counts as a no). Once answered the card shrinks to one line.

import { H_ } from './appState.js'
import { LIVE, toast } from './chatActions.js'
import { mw, rect, text } from './drawPrimitives.js'
import { hit } from './hitRegions.js'
import { V } from './shared.js'
import { wrap } from './uiControls.js'

/** Draw the pending or answered approval of message `m` at `c`; returns the y below it. */
// what is asked, short: the card text often wraps the real item in "The agent wants to: Run a script that will do 1 thing that needs your OK: 1. ..."
const brief = (t) => {
  const lines = String(t || '')
    .split('\n')
    .map((l) => l.trim().replace(/^The agent wants to:\s*/i, ''))
    .filter((l) => l && !/needs? your OK:?$/i.test(l) && !/^allow it\??$/i.test(l))
    .map((l) => l.replace(/^\d+\.\s*/, '').replace(/^Run on this computer:\s*/i, ''))
  return lines.join(' · ') || String(t || '')
}

/** Answer a pending approval: from its buttons, or from words typed in the box. */
export function answerApproval(a, ok, choice) {
  if (a?.state !== 'pending') return
  a.state = choice ? 'chosen' : ok ? 'allowed' : 'denied'
  a.choice = choice
  LIVE?.answer(a.id, ok, choice || '').catch(() => toast('Zod could not send your answer', null, 'danger'))
}

export function approvalCard(m, X, c) {
  const a = m?.approval
  if (!a) return c
  const answer = (ok, choice) => answerApproval(a, ok, choice)
  if (a.state !== 'pending') {
    const said =
      a.state === 'allowed'
        ? 'Allowed'
        : a.state === 'denied'
          ? 'Denied'
          : a.state === 'expired'
            ? 'Timed out'
            : `Chose ${a.choice || ''}`
    const ok = a.state === 'allowed' || a.state === 'chosen'
    rect(X + 4, c + 5, 6, 6, ok ? '#4ec27a' : '#e5857d')
    text(`${said}: ${brief(a.text).slice(0, 110)}`, X + 18, c + 8, { size: 12.5, color: ok ? '#a3a19b' : '#c9a29e' })
    return c + 30
  }
  // one quiet row: a small amber dot, what is asked (two lines at most), and the answers at the right
  const buttons = a.choices?.length
    ? a.choices.map((ch, i) => [String(ch), i === 0 ? 'primary' : 'ghost', () => answer(true, String(ch))])
    : [
        ['Allow', 'primary', () => answer(true)],
        ['Deny', 'ghost', () => answer(false)],
      ]
  const bw = buttons.reduce((t, [label]) => t + mw(label, 13, 600) + 20, 0),
    w = V.TW + 20,
    lines = wrap(brief(a.text) || 'The agent needs your OK.', Math.max(120, w - bw - 44), 13.5).slice(0, 2),
    h = Math.max(40, 14 + lines.length * 19)
  if (V.dry) V.pendingCard = { id: a.id, top: c, bottom: c + h } // the measuring pass tells the layout where the card stands, so it can be scrolled into view
  // no box: a thin amber line at the left, what is asked, and the answers as plain words at the right
  rect(X - 10, c + 2, 2, h - 4, '#e8b84a')
  lines.forEach((l, i) => {
    text(l, X + 2, c + h / 2 + (i - (lines.length - 1) / 2) * 19, { size: 13.5, color: '#e3e1db', nb: 1 })
  })
  let bx = X - 10 + w - bw
  buttons.forEach(([label, kind, fn], i) => {
    const id = `${a.id}b${i}`,
      tw = mw(label, 13, 600),
      hv = H_(id)
    text(label, bx, c + h / 2, {
      size: 13,
      weight: 600,
      color: hv ? '#ffffff' : kind === 'primary' ? '#e8b84a' : '#8c8a84',
      nb: 1,
    })
    if (hv) rect(bx, c + h / 2 + 9, tw, 1, '#ffffff', { opacity: 0.6 })
    hit(bx - 6, c + h / 2 - 14, tw + 12, 28, id, fn)
    bx += tw + 20
  })
  return c + h + 12
}
