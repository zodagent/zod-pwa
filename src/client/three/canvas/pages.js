import { APPS, MODALS } from './appCatalog.js'
import { dirty, H_, st } from './appState.js'
import { rect, sbar, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { placeInfo } from './placesAndSplash.js'
import { setClip } from './renderCore.js'
import { G, V } from './shared.js'

/* one full page for every place */
export function appPage(view) {
  const info = placeInfo(view),
    app = APPS[view]
  G.fpChrome()
  const [x, w] = G.fpCol(),
    bare = !!app?.bare, // a page with no title block that fills the window edge to edge (the terminal)
    cw = bare ? V.W - 12 : Math.min(w, 1040),
    px = bare ? 6 : x + Math.round((w - cw) / 2)
  // top bar: back, breadcrumb, close
  // in a side panel there is no breadcrumb: the panel itself says where you are, and the cross closes it
  const pan = st.modal?.type === 'page',
    tb = V.SPLIT
  if (!pan) {
    // beside a chat the breadcrumb lives in the top bar (after the logo) instead of taking a row of its own
    const cx = tb ? 88 - V.OX : px,
      cy = tb ? 20 - V.PGY : 28
    icon('chevL', cx + 8, cy, 15, H_('apb') ? '#ffffff' : '#a3a19b', 1.6)
    hit(cx - 6, cy - 16, 30, 32, 'apb', () => {
      if (st.modal) st.modal = null
      else st.view = 'Home'
      dirty()
    })
    text('Home', cx + 24, cy, { size: 13, color: H_('apb2') ? '#ffffff' : '#8c8a84' })
    hit(cx + 20, cy - 14, 60, 28, 'apb2', () => {
      if (st.modal) st.modal = null
      else st.view = 'Home'
      dirty()
    })
    text('/', cx + 70, cy, { size: 13, color: '#4a4a47' })
    text(view === 'Updates' ? 'Notifications' : view, cx + 84, cy, { size: 13, weight: 600, color: '#d3d1cb' })
  }
  G.fpClose()
  const cyp = pan ? 6 : tb ? 6 : 34
  let hy = cyp + 30
  if (pan) {
    // a panel's header is one slim line: the place's name (what it is for sits in the tooltip-sized subtitle below it, only when there is room)
    text(view, px, 26, { size: 17, weight: 600, color: '#f1efe9' })
    hy = 44
  } else if (bare) {
    hy = cyp + 14
  } else {
    text(String(info[0]).toUpperCase(), px, hy + 4, { size: 11, weight: 700, color: '#8c8a84' })
    text(info[2], px, hy + 30, { size: 24, weight: 600, color: '#f1efe9' })
    const ls = G.wrap(info[3], Math.min(cw, 700), 13.5)
    ls.forEach((l, i) => {
      text(l, px, hy + 56 + i * 20, { size: 13.5, color: '#8c8a84' })
    })
    hy += 62 + ls.length * 20
  }
  if (!pan && !bare) rect(px, hy, cw, 1, '#33332f')
  const top = hy + 1,
    bottom = V.H
  // body (scrolls)
  V.PTW = cw
  V.dry = true
  const bot = app.draw(px, cw, 0)
  V.dry = false
  st.pageMax = Math.max(0, bot + 20 - (bottom - top))
  st.pageSc = G.clamp(st.pageSc, 0, st.pageMax)
  setClip(top, bottom, 24)
  app.draw(px, cw, top + 22 - st.pageSc)
  setClip(0, V.H)
  if (st.pageMax > 0) {
    const vh = bottom - top - 24,
      th = Math.max(30, (vh * vh) / (vh + st.pageMax))
    sbar(V.W - 10, top + 12, vh, th, st.pageSc / st.pageMax, 'page')
  }
}

/** How tall a page's panel needs to be for what it holds (measured with the page's own body), so a short page is a short panel. */
function appPageHeight(view) {
  const app = APPS[view],
    cw = Math.min(V.W - 40, 1040)
  if (!app) return 400
  V.PTW = cw
  V.dry = true
  const bot = app.draw(20, cw, 0)
  V.dry = false
  return 44 + bot + 60
}

// the pages that open as a side panel (connectors, routines, vaults, profile): the page itself, drawn in the panel's column
MODALS.page = (m) =>
  G.panelShell(
    {
      ...m,
      wide: true,
      fit: (pw) => {
        const sv = st.view,
          sw = V.W
        st.view = m.view
        V.W = pw
        const h = appPageHeight(m.view)
        V.W = sw
        st.view = sv
        return h
      },
    },
    () => {
      const sv = st.view
      st.view = m.view
      appPage(m.view)
      st.view = sv
    },
  )
