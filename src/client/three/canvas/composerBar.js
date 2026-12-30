// The Home composer's bar, now under every chat's message box: the folder, the model and the mode on the left (each opens a talk in the chat),
// and the places on the right. Nothing here is a menu: a press asks Zod, in the chat.

import { conv, H_, st } from './appState.js'
import { LIVE } from './chatActions.js'
import { disc, mw, rect, text } from './drawPrimitives.js'
import { hit, icon, shortModel } from './hitRegions.js'
import { G, V } from './shared.js'

const BAR_H = 30

/** The bar, in the room under the box (g.bottom to the window's foot). `k` is how far the box is open (0 to 1): it appears with it. */
function drawComposerBar(g, k) {
  if (k < 0.5 || G.FULLONLY?.()) return
  // the box carries on down to the foot of the window, in its own colour, so what scrolls under the chat (pictures, tables) never shows behind the bar
  rect(g.cl, g.bottom - 26, g.cw2, V.H - (g.bottom - 26) + 2, '#1d1c1b', { r: 24 })
  const y = g.bottom + 17,
    used = conv(st.sel)?.ctx || 0,
    win = G.CX?.win > 0 ? G.CX.win : 128000,
    fill = used > 0 && used <= win ? Math.round((used / win) * 100) : 0,
    routinesOn = (st.routines || []).filter((r) => r.on).length,
    servers = (G.CX?.servers || []).filter((v) => v.status === 'connected').length,
    // one status line of plain words: what thinks, how it works, what is on; each part opens its talk in the chat
    /** @type {any[][]} */
    items = [
      [
        'cbm',
        st.listener?.active
          ? `${st.listener.client || 'A client'} · answering`
          : LIVE && !st.linked
            ? 'No model linked'
            : shortModel(st.model),
        () => (LIVE ? G.chatPanel('settings', 'provider') : G.chatPanel('session')),
        st.listener?.active ? '#3fb97a' : LIVE && !st.linked ? '#e5534b' : null,
      ],
      ['cbo', st.mode === 'Auto' ? 'runs on its own' : 'asks first', () => G.chatPanel('session'), null],
      ...(routinesOn
        ? [['cbr', `${routinesOn} routine${routinesOn === 1 ? '' : 's'} on`, () => G.goPage('Routines'), null]]
        : []),
      ...(servers
        ? [['cbc', `${servers} connector${servers === 1 ? '' : 's'}`, () => G.goPage('Connectors'), null]]
        : []),
      ...(fill >= 70
        ? [['cbx', `memory ${fill}%`, () => G.chatPanel('context'), fill >= 90 ? '#e5534b' : '#e8b84a']]
        : []),
    ]
  let x = g.cl + 12
  if (LIVE && st.linked) disc(x - 4, y, 3, '#3fb97a')
  if (LIVE && st.linked) x += 6
  items.forEach(([id, label, fn, col], i) => {
    const w = mw(label, 12.5),
      hv = H_(id)
    if (x + w > g.R - (g.cw2 < 620 ? 8 : 250)) return
    text(label, x, y, {
      size: 12.5,
      weight: col ? 600 : 400,
      color: hv ? '#ffffff' : col || (i === 0 ? '#c3c1bb' : '#8c8a84'),
      nb: 1,
    })
    if (hv) rect(x, y + 9, w, 1, '#ffffff', { opacity: 0.6 })
    hit(x - 4, y - 12, w + 8, 24, id, fn)
    x += w
    if (i < items.length - 1) {
      text('·', x + 9, y, { size: 12.5, color: '#55534e', align: 'c', nb: 1 })
      x += 18
    }
  })
  if (g.cw2 < 620) return
  /** @type {[string, string, () => unknown][]} */
  const links = [
    ['Routines', 'clock', () => G.goPage('Routines')],
    ['Connectors', 'plug', () => G.goPage('Connectors')],
    ['Usage', 'list', () => G.chatPanel('usage')],
    [
      'Log out',
      'logout',
      async () => {
        // this browser forgets the daemon (the daemon, its chats and its keys stay); the setup screen asks to log in again
        await fetch('/api/daemon/unlink', { method: 'POST' }).catch(() => {})
        location.reload()
      },
    ],
  ]
  let rx = g.R - 8
  for (let i = links.length - 1; i >= 0; i--) {
    const [label, ic, fn] = links[i],
      id = `cbl${i}`,
      w = mw(label, 12.5, 500) + 30,
      hv = H_(id)
    rx -= w
    if (rx < x + 20) break
    icon(ic, rx + 8, y, 13, hv ? '#ffffff' : '#8c8a84', 1.4)
    text(label, rx + 22, y, { size: 12.5, weight: 500, color: hv ? '#ffffff' : '#a9a7a1', nb: 1 })
    hit(rx - 4, y - 12, w - 2, 24, id, fn)
  }
}

G.BAR_H = BAR_H
G.drawComposerBar = drawComposerBar
