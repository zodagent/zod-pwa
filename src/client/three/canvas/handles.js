// The grips that resize the sidebar, the dim behind a sidebar that is over the chat, and the grip between a chat and a page in split view.

import { dirty, H_, st } from './appState.js'
import { disc, rect, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { AN, anim, DS } from './renderCore.js'
import { G, V } from './shared.js'
export function scrim(close, k = 1) {
  const sg = V.GS,
    sd = V.GDY
  V.GS = 1
  V.GDY = 0
  rect(0, 0, V.W, V.H, '#000000', { opacity: 0.55 * k })
  V.GS = sg
  V.GDY = sd
  hit(0, 0, V.W, V.H, 'scrim', close, { cur: 'default' })
}

export function drawSplitGrip() {
  const x = V.W - V.CPW - 4,
    dg = st.drag && st.drag.k === 'cp',
    on = H_('cpg') || dg
  hit(x - 6, 44, 12, V.H - 44, 'cpg', () => {}, {
    drag: 'cp',
    cur: 'col-resize',
    dbl: () => {
      st.cpW = 0
      dirty()
    },
  })
  const gy = TAB_Y,
    hvT = H_('cph')
  handleTab(x, gy, anim('hcapcp', on || hvT ? 1 : 0, 14), hvT, on, 'chevR', 'l', dg, 7)
  hit(x, gy, TAB_W, 22, 'cph', () => {
    st.cpHide = true
    dirty()
  })
  hit(x, gy + 22, TAB_W, 24, 'cpg2', () => {}, { drag: 'cp', cur: 'col-resize' })
  if (dg) text(`${Math.round(V.CPW)} px`, x + TAB_W + 8, gy + 23, { size: 12.5, weight: 700, color: DS.accent, nb: 1 }) // beside the handle, inside the panel, plain gold words
}

const TAB_W = 26,
  TAB_H = 46,
  TAB_Y = 64

/** The one resize handle used everywhere: like the composer, a small notch bitten into the wallpaper's edge near the top. At rest it is a slim bite;
 * pointed at, it opens wide enough for the collapse arrow and the grip dots. It is carved by the same shape the composer and the header use, in the
 * panel's own colour (nothing is drawn over the picture). `side` 'l' = the panel is on the notch's left. */
function handleTab(edgeX, gy, k, hotTop, hotGrip, arrow, side, dragging, slot = 1) {
  const hot = hotTop || hotGrip,
    w = 13 + 9 * k,
    wallEdge = side === 'l' ? edgeX + 6 : edgeX - 6
  // every handle has its own notch in the wallpaper's carve (the sidebar's, the right panel's, the split divider's), all the same shape
  st.notches[slot] =
    side === 'l'
      ? [edgeX - 10, gy - 6, wallEdge - (edgeX - 10) + w, TAB_H + 12]
      : [wallEdge - w, gy - 6, w + 16, TAB_H + 12]
  const cx = side === 'l' ? wallEdge + w / 2 - 2 : wallEdge - w / 2 + 2,
    // at rest the notch already shows its little arrow, centred; pointed at, the grip dots appear under it
    ay = gy + TAB_H / 2 - 12 * k
  icon(arrow, cx, ay, 11 + 2 * k, hotTop ? '#ffffff' : hot ? '#e3e1db' : '#a3a19b', 1.9)
  if (k > 0.5) {
    const ga = V.GA
    V.GA = ga * Math.min(1, (k - 0.5) * 2)
    ;[0, 1, 2].forEach((i) => {
      disc(cx, gy + 29 + i * 5, 1.5, dragging ? DS.accent : hotGrip ? '#cfcdc7' : '#7d7b75')
    })
    V.GA = ga
  }
}

export function drawHandles() {
  const mk = (x, k, id, cur, mini, flip) => {
    const dg = st.drag && st.drag.k === k,
      hc = H_(`${id}c`),
      hg = H_(id) || H_(`${id}g`) || dg
    hit(x - 6, 44, 12, V.H - 44, id, () => {}, {
      drag: k,
      cur: 'col-resize',
      dbl: () => {
        if (k === 'sb') {
          st.sbW = 420
          st.sbMini = false
        } else {
          st.rpW = 317
          st.rpMini = false
        }
        V.persist()
        dirty()
      },
    })
    const gy = TAB_Y,
      tx0 = flip ? x - TAB_W : x
    handleTab(
      x,
      gy,
      anim(`hcap${id}`, hc || hg ? 1 : 0, 14),
      hc,
      hg,
      flip ? (mini ? 'chevL' : 'chevR') : mini ? 'chevR' : 'chevL',
      flip ? 'r' : 'l',
      dg,
      flip ? 6 : 1,
    )
    hit(tx0, gy, TAB_W, 22, `${id}c`, () => {
      if (k === 'sb') st.sbMini = !st.sbMini
      else st.rpMini = !st.rpMini
      dirty()
    })
    hit(tx0, gy + 22, TAB_W, 24, `${id}g`, () => {}, { drag: k, cur: 'col-resize' })
    // beside the handle, inside its own panel (the sidebar is on its left, the right panel on its right): plain gold words
    if (dg)
      text(mini ? 'Mini' : `${cur} px`, flip ? x + TAB_W + 8 : x - TAB_W - 8, gy + 23, {
        size: 12.5,
        weight: 700,
        color: DS.accent,
        align: flip ? 'l' : 'r',
        nb: 1,
      })
  }
  if (st.sidebar && st.sbDock && AN.sbk.v > 0.98) mk(V.SBW, 'sb', 'rzS', Math.round(st.sbW), st.sbMini, false)
  if (st.right && st.rpDock && AN.rpk.v > 0.98) mk(V.W - V.RPW, 'rp', 'rzR', Math.round(st.rpW), st.rpMini, true)
}

Object.assign(G, { scrim })
