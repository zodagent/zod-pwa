// Replying to one message of Zod: the Reply action under it, the quote above the message box until it is sent, and the quote in the sent message.
// The quote goes with the message like an attachment does (attached.js), so queueing and editing a message keep it. A press on a quote goes to the message.

import { dirty, H_, msgsOf, st } from './appState.js'
import { notReply, quoteOf, replyOf, replyTo } from './attached.js'
import { toast } from './chatActions.js'
import { mw, rect, text } from './drawPrimitives.js'
import { hit, I, icon } from './hitRegions.js'
import { navTo } from './homePage.js'
import { G } from './shared.js'
import { fit } from './suggestModel.js'

const INK = '#e8b84a'
export const REPLY_H = 40 // the room the quote takes above the message box
export const QUOTE_H = 32 // and above the words of a sent message

/** Reply to this message: the next one sent quotes it. */
export function startReply(m) {
  st.att = [replyTo(m.t), ...notReply(st.att)]
  st.kb = 'input'
  G.focusSink()
  dirty()
}

export function dropReply() {
  st.att = notReply(st.att)
  dirty()
}

/** Scroll to the message a quote is of. */
function goToQuoted(q) {
  const at = msgsOf(st.sel).findLast((m) => m.r === 'a' && quoteOf(m.t) === q.text),
    stop = at && st.navItems?.find((i) => i.m === at)
  if (stop) navTo(stop)
  else toast('That message is further up: press "Show earlier messages"')
}

/** The quote above the message box; `foot` is its lower edge. */
export function drawReplyBand(x, foot, w) {
  const q = replyOf(st.att),
    top = foot - REPLY_H + 2,
    mid = top + 16,
    who = 'Replying to Zod',
    tx = x + 38 + mw(who, 12.5, 600) + 10,
    over = H_('rpgo')
  rect(x, top, w, 32, '#2d2c2a', { r: 8 })
  rect(x + 8, top + 8, 3, 16, INK, { r: 1.5 })
  icon('reply', x + 25, mid, 14, INK, 1.6)
  text(who, x + 38, mid, { size: 12.5, weight: 600, color: '#efede7', nb: 1 })
  text(
    fit((t) => mw(t, 12.5), q.name, x + w - 40 - tx),
    tx,
    mid,
    { size: 12.5, color: over ? '#efede7' : '#a3a19b', nb: 1 },
  )
  hit(x, top, w - 34, 32, 'rpgo', () => goToQuoted(q), { tip: 'Go to this message' })
  icon('x', x + w - 18, mid, 12, H_('rpx') ? '#ffffff' : '#a3a19b', 1.6)
  hit(x + w - 32, top + 2, 28, 28, 'rpx', dropReply, { tip: 'Do not reply to it' })
}

/** How wide a sent message has to be for its quote. */
export const quoteWidth = (q, max) => Math.min(max, Math.ceil(mw(q.name, 13)) + 32)

/** The quote at the top of a sent message. */
export function drawQuote(q, x, top, w, id) {
  const mid = top + 11,
    col = H_(id) ? '#efede7' : '#a3a19b'
  rect(x, top + 2, 3, 18, INK, { r: 1.5 })
  icon('reply', x + 16, mid, 13, col, 1.5)
  text(
    fit((t) => mw(t, 13), q.name, w - 28),
    x + 28,
    mid,
    { size: 13, color: col, nb: 1 },
  )
  hit(x, top, w, 24, id, () => goToQuoted(q), { tip: 'Go to this message' })
}

Object.assign(I, {
  reply: (g) => {
    g.moveTo(8, 4.5)
    g.lineTo(3.5, 9)
    g.lineTo(8, 13.5)
    g.moveTo(3.5, 9)
    g.lineTo(11.5, 9)
    g.quadraticCurveTo(16.5, 9, 16.5, 15.5)
  },
})
