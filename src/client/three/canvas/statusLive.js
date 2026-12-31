// The status teller on the canvas: reads what is really going on (the chats being answered, their rows, a question waiting, routines, an update) into statusWords' input,
// and draws one line: a braille loader that fits the phase, what Zod is doing in words, how long, and (in a chat) a chevron that opens the last steps.

import { dirty, H_, msgsOf, RUNNING, st } from './appState.js'
import { relayWord } from './daemonNeeded.js'
import { srcInk } from './decisionRow.js'
import { mw, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { MONO } from './renderCore.js'
import { V } from './shared.js'
import { frameOf, PHASE_INK } from './statusFrames.js'
import { fmtElapsed, overall, recentSteps, statusOf } from './statusWords.js'

/** The status of one chat that is being answered (null when it is not). */
export function statusFor(id) {
  if (!RUNNING.has(id)) return null
  const l = msgsOf(id),
    last = l.at(-1),
    m = last?.r === 'a' ? last : null
  return statusOf({
    now: Date.now(),
    since: m?.ts || last?.ts || 0,
    running: true,
    waiting: m?.approval?.state === 'pending' ? m.approval : null,
    tools: m?.tools || [],
    typing: !!m && !!m.t && !!m.streaming,
  })
}

/** Everything Zod is doing now apart from the chat open in front of the person, as one line (the sidebar's), or null when there is nothing else. `update` is the update row's own words while it checks or downloads. */
export function statusNow(update = '') {
  const ids = [...RUNNING].sort((a, b) => Number(b === st.sel) - Number(a === st.sel)),
    // the chat that is open tells its own status (in its reply and the message box): the sidebar says only what is NOT already in front of the person
    chats = ids
      .filter((id) => !(st.view === 'chat' && id === st.sel))
      .map((id) => ({ id, status: statusFor(id) }))
      .filter((c) => c.status),
    routines = (st.routines || []).filter((r) => r.status === 'running').map((r) => r.title || r.name || 'a routine')
  return overall({ chats, routines, update, noun: relayWord('relay', 'routine') })
}

const ink = (s) =>
  s.phase === 'decide' || s.phase === 'write'
    ? srcInk(s.src || (s.phase === 'write' ? 'chat' : 'decision'))
    : PHASE_INK[s.phase]
const fit = (str, w, size) => {
  let s = str
  while (s.length > 4 && mw(s, size) > w) s = `${s.slice(0, -2).trimEnd()}…`
  return s
}

/**
 * One line at (x, y): the loader, the words, the time. Draws nothing and returns 0 for a null status. `o`: { size, maxW, time (show how long), color (the words), id (a chevron opens details), open }.
 * Returns the width used.
 */
export function drawStatus(s, x, y, o = {}) {
  if (!s) return 0
  const size = o.size || 14,
    f = frameOf(s.phase, performance.now()),
    col = ink(s),
    gw = mw(f.glyph, size + 3, 400, MONO) + 9,
    time = o.time === false || !s.since ? '' : fmtElapsed(Date.now() - s.since),
    tw = time ? mw(time, size - 1.5) + 12 : 0,
    cw = o.id ? 22 : 0,
    words = fit(s.text, (o.maxW || 520) - gw - tw - cw, size)
  text(f.glyph, x, y, { size: size + 3, fam: MONO, color: col, nb: 1 })
  const ww = text(words, x + gw, y, { size, color: o.color || '#a3a19b', nb: 1 }) // nb: the loader is drawn above; the words must not get the automatic one too ("Checking for updates…" did)
  if (time) text(time, x + gw + ww + 12, y, { size: size - 1.5, color: '#77756f' })
  if (o.id) {
    const cx = x + gw + ww + tw + 6,
      hv = H_(o.id)
    icon(o.open ? 'chevD' : 'chevR', cx, y + 1, 11, hv ? '#d3d1cb' : '#8c8a84', 1.6)
    hit(x - 4, y - 13, gw + ww + tw + cw + 8, 26, o.id, o.toggle)
  }
  dirty() // the loader moves: redraw while it is there, and only then
  return gw + ww + tw + cw
}

/** The last steps of a reply that is working, one quiet line each, under the status line. Returns their height. */
export function drawSteps(m, x, y) {
  const steps = recentSteps(m.tools, 5)
  steps.forEach((r, i) => {
    const yy = y + i * 20
    text(r.ok ? '✓' : '✕', x + 4, yy, { size: 12, color: r.ok ? '#6fb08a' : '#e5857d' })
    text(r.text, x + 22, yy, { size: 12.5, color: '#8c8a84' })
    if (r.ms)
      text(r.ms < 1000 ? `${r.ms}ms` : `${(r.ms / 1000).toFixed(1)}s`, x + 520, yy, {
        size: 11.5,
        color: '#66645f',
        align: 'r',
      })
  })
  return steps.length ? steps.length * 20 + 6 : 0
}

/** The chat's live line for a reply that is still working, with its details when open. Returns the extra height under the line (0 when shut). */
export function liveLine(m, X, c, w) {
  const s = statusFor(st.sel)
  if (!s) return 0
  const key = `${st.sel}|${m.mid || m.ts}`,
    open = !!st.statusOpen?.[key]
  V.liveLineAt = performance.now() // told to the message box, which then does not say it again
  drawStatus(s, X + 2, c, {
    size: 15,
    maxW: w,
    color: '#a3a19b',
    id: `st${key}`,
    open,
    toggle: () => {
      st.statusOpen = { ...st.statusOpen, [key]: !open }
      dirty()
    },
  })
  return open ? drawSteps(m, X + 20, c + 26) + 4 : 0
}

/** Is the chat open now waiting for the person (the composer is calm then)? */
export const waitingNow = () => statusFor(st.sel)?.phase === 'wait'
