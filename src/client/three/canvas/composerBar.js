// The Home composer's bar, now under every chat's message box: the mode (Ask or Auto, switched right here) and the folder on the left,
// and the places on the right. Nothing here is a menu.

import { conv, H_, st } from './appState.js'
import { LIVE, liveMode } from './chatActions.js'
import { folderLabel } from './composerPicks.js'
import { relaysOn } from './daemonNeeded.js'
import { mw, rect, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { pageList } from './pageWidgets.js'
import { RL } from './relays.js'
import { countLine } from './relayWords.js'
import { DS } from './renderCore.js'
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
    auto = st.mode === 'Auto',
    folder = folderLabel(),
    // one status line of plain words: how it works, where, what is on. `joined` parts are the two sides of one switch.
    /** @type {any[][]} */
    items = [
      // the model is changed in Settings, so its name is not here: only that there is none, or that another client answers
      ...(st.listener?.active
        ? [['cbm', `${st.listener.client || 'A client'} · answering`, () => G.openSettings(), '#3fb97a']]
        : LIVE && !st.linked
          ? [['cbm', 'No model linked', () => G.openSettings(), '#e5534b']]
          : []),
      // the mode is a switch: both words are here, the one in use is lit
      ['cbask', 'Ask', () => liveMode('Ask'), auto ? null : DS.accent, true],
      ['cbauto', 'Auto', () => liveMode('Auto'), auto ? DS.accent : null, true],
      ['cbf', folder.length > 18 ? `${folder.slice(0, 17)}…` : folder, () => G.openFolderPicker(), null],
      ...(relaysOn() && countLine(RL.list?.counts)
        ? [['cbr', countLine(RL.list.counts), () => G.goPage('Relays'), null, false, 'relay']]
        : []),
      ...(routinesOn && !relaysOn()
        ? [['cbr', `${routinesOn} routine${routinesOn === 1 ? '' : 's'} on`, () => G.goPage('Routines'), null]]
        : []),
      ...(servers && !relaysOn()
        ? [['cbc', `${servers} connector${servers === 1 ? '' : 's'}`, () => G.goPage('Connectors'), null]]
        : []),
      ...(fill >= 70
        ? [['cbx', `memory ${fill}%`, () => G.chatPanel('context'), fill >= 90 ? '#e5534b' : '#e8b84a']]
        : []),
    ]
  let x = g.cl + 12
  items.forEach(([id, label, fn, col, joined, ic], i) => {
    const lead = ic ? 18 : 0,
      w = mw(label, 12.5) + lead,
      hv = H_(id)
    if (x + w > g.R - (g.cw2 < 620 ? 8 : 250)) return
    if (joined && col) rect(x - 7, y - 10, w + 14, 20, '#34332f', { r: 10 }) // the side in use
    if (ic) icon(ic, x + 6, y, 13, hv ? '#ffffff' : '#8c8a84', 1.4)
    text(label, x + lead, y, {
      size: 12.5,
      weight: col ? 600 : 400,
      color: hv ? '#ffffff' : col || '#8c8a84',
      nb: 1,
    })
    if (hv && !joined) rect(x, y + 9, w, 1, '#ffffff', { opacity: 0.6 })
    hit(x - 4, y - 12, w + 8, 24, id, fn)
    x += w
    if (joined) x += items[i + 1]?.[4] ? 16 : 22
    else if (i < items.length - 1) {
      text('·', x + 9, y, { size: 12.5, color: '#55534e', align: 'c', nb: 1 })
      x += 18
    }
  })
  if (g.cw2 < 620) return
  /** @type {[string, string, () => unknown][]} */
  const links = [
    ...pageList().map(([n, ic]) => /** @type {[string, string, () => unknown]} */ ([n, ic, () => G.goPage(n)])),
    ['Usage', 'list', () => G.chatPanel('usage')],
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
