import { startFaviconAnimation } from '../favicon.js'
import { markPathD, runMarkLoop } from '../logoMorph.js'
import { WORD_D } from '../logoPaths.js'
import { MODALS } from './appCatalog.js'
import { dirty, H_, select, st } from './appState.js'
import { caretSlot, editText, shapeshifter } from './caret.js'
import { copyText, LIVE, NATIVE, toast } from './chatActions.js'
import { drawViewer } from './chatImages.js'
import { justCopied } from './copyFeedback.js'
import { blob, markRect, mw, plane, rect, sbar, text } from './drawPrimitives.js'
import { DATA, hit, icon } from './hitRegions.js'
import { goPage, pTabs } from './pageWidgets.js'
import { AN, easeBack, MONO, setClip, T } from './renderCore.js'
import { paletteItems } from './sendAndReply.js'
import { reduced } from './settingsNetwork.js'
import { G, V } from './shared.js'
import { artArt } from './sidebar.js'
import { fpChrome, fpClose, openSettings, searchResults } from './sidePanels.js'
import { clamp, pill, wrap } from './uiControls.js'

// what each kind of result is called in its header: where in Zod it was found
const GROUP = {
  Chat: 'Chats',
  Routine: 'Routines',
  Page: 'Pages',
  Run: 'Routine runs',
  Notification: 'Notifications',
  Connector: 'Connectors',
  Setting: 'Settings',
  Action: 'Actions',
  Message: 'Inside chats',
}

export function drawSearchPage() {
  fpChrome()
  const w = Math.min(820, V.W - 40),
    x = Math.round((V.W - w) / 2),
    narrow = w < 560
  st.qTab = st.qTab || 'All'
  if (st.qSel == null || st.qPrev !== st.q) {
    st.qSel = 0
    st.qPrev = st.q
  }
  const TABS = [
    ['All', null],
    ['Chats', 'chats'],
    ['Routines', 'routines'],
    ['Pages', 'pages'],
    ['Settings', 'settings'],
    ['Connectors', 'connectors'],
  ]
  const setTab = (t) => {
    st.qTab = t
    const key = (TABS.find((z) => z[0] === t) || [])[1]
    Object.keys(st.qscope).forEach((k) => {
      st.qscope[k] = !key || k === key
    })
    st.qSel = 0
    st.fpSc = 0
    dirty()
  }
  const pan = true
  const body0 = (y0, sc = 0) => {
    let y = y0 + 4
    const foc = st.kb === 'field' && st.field && st.field.key === 'q',
      res = searchResults()
    text('Search', x, 26, { size: 17, weight: 600, color: '#f1efe9' })
    y += 2
    const FH = 40
    rect(x, y, w, FH, '#1b1b1a', { r: 10, stroke: foc ? '#7a7870' : '#34332f' })
    icon('search', x + 22, y + FH / 2, 15, '#8c8a84', 1.5)
    if (st.q) {
      editText(st.q, x + 44, y + FH / 2, { size: 14, color: '#f1efe9', active: foc, maxW: w - 100 })
      icon('x', x + w - 22, y + FH / 2, 13, H_('qclr') ? '#ffffff' : '#8c8a84', 1.6)
      hit(x + w - 40, y + FH / 2 - 16, 32, 32, 'qclr', () => {
        st.q = ''
        dirty()
      })
    } else {
      text(narrow ? 'Search Zod' : 'Search chats, routines, pages and settings', x + 44 + caretSlot(foc), y + FH / 2, {
        size: 14,
        color: '#6f6d68',
      })
      if (foc) shapeshifter(x + 43, y + FH / 2, 20, '', 15)
    }
    hit(
      x,
      y,
      w - 52,
      FH,
      'qbox',
      () => {
        st.field = { obj: st, key: 'q' }
      },
      { kb: 'field', cur: 'text' },
    )
    y += 62
    V.PTW = w
    V.PTBG = '#1f1f1e'
    pTabs(
      x - 11,
      y,
      TABS.map((z) => z[0]),
      st.qTab,
      'qtab',
      setTab,
    )
    y += 26
    // the box and tabs stay put; only the results scroll, under them
    const hdrEnd = y
    y -= sc
    setClip(hdrEnd - 6, V.H, 16)
    let gi = 0
    const panBg = (n, heads = 0) => {
      if (n) rect(x, y, w, n * 50 + heads * 30, '#1d1c1b', { r: 12, stroke: '#2c2c2a' })
      gi = 0
    }
    // the words typed, found inside a line: draw a soft mark behind each place they match (the line is drawn on top)
    let marks = []
    const mark = (shown, px, ty, size, weight) => {
      const low = shown.toLowerCase(),
        hits = []
      marks.forEach((m) => {
        for (let at = low.indexOf(m); at >= 0; at = low.indexOf(m, at + m.length)) hits.push([at, at + m.length])
      })
      hits
        .sort((a, b) => a[0] - b[0])
        .reduce((done, h) => {
          const last = done.at(-1)
          if (last && h[0] <= last[1]) last[1] = Math.max(last[1], h[1])
          else done.push([...h])
          return done
        }, [])
        .forEach(([a, b]) => {
          const bx = px + mw(shown.slice(0, a), size, weight)
          markRect(bx, ty, mw(shown.slice(a, b), size, weight), size)
        })
    }
    const row = (ic, title, sub, kind, id, fn, sel) => {
      const h = 50,
        cy = y + h / 2,
        hv = H_(id)
      if (gi++) rect(x + 14, y, w - 28, 1, '#2a2a28')
      if (sel || hv) rect(x + 4, y + 3, w - 8, h - 6, sel ? '#2a2928' : '#232322', { r: 9 })
      G.tile(x + 14, cy - 15, 30, title, G.hashCol(title), ic)
      const kw = kind ? mw(kind.toUpperCase(), 10, 600) + 22 : 0,
        room = w - 60 - kw - 24
      let t = title
      while (mw(t, 14, 500) > room && t.length > 3) t = t.slice(0, -2)
      const shownT = t + (t !== title ? '…' : '')
      mark(shownT, x + 58, sub ? cy - 8 : cy, 14, 500)
      text(shownT, x + 58, sub ? cy - 8 : cy, { size: 14, weight: 500, color: '#f1efe9' })
      if (sub) {
        let sb = sub
        while (mw(sb, 12) > room && sb.length > 3) sb = sb.slice(0, -2)
        const shownS = sb + (sb !== sub ? '…' : '')
        mark(shownS, x + 58, cy + 10, 12)
        text(shownS, x + 58, cy + 10, { size: 12, color: '#8c8a84' })
      }
      if (kind) text(kind.toUpperCase(), x + w - 14, cy, { size: 10, weight: 600, color: '#6f6d68', align: 'r' })
      hit(x, y, w, h, id, () => {
        if (st.modal?.type === 'search') st.modal = null
        fn()
      })
      y += h
    }
    const head = (t, r) => {
      text(t, x, y + 8, { size: 10.5, weight: 700, color: '#7d7b75' })
      if (r) text(r, x + w, y + 8, { size: 11.5, color: '#6f6d68', align: 'r' })
      y += 26
    }
    if (res) {
      if (res.doAct) {
        rect(x, y, w, 40, '#2a2420', { r: 8 })
        text(`Press Enter to ${res.doAct} ${res.filter((r) => r.id).length} chats`, x + 16, y + 20, {
          size: 13,
          color: '#e0b96a',
        })
        y += 52
      }
      if (!res.length) {
        text(`No results for “${st.q}”`, x, y + 24, { size: 14.5, weight: 600, color: '#c9c7c1' })
        text(st.qTab === 'All' ? 'Try fewer words.' : 'Try All, or fewer words.', x, y + 48, {
          size: 13,
          color: '#8c8a84',
        })
        return y + 90
      }
      if (!pan) head('RESULTS', res.length + (res.length === 1 ? ' match' : ' matches'))
      marks = (res.words || []).filter((w) => w.length > 0)
      const shown = res.slice(0, 30),
        sel = Math.min(st.qSel, res.length - 1),
        groups = shown.reduce((n, r, i) => n + (i === 0 || r.k !== shown[i - 1].k ? 1 : 0), 0)
      st.qSel = sel
      panBg(shown.length, groups)
      // a header above each kind of result says where it comes from, with how many were found
      shown.forEach((r, i) => {
        if (i === 0 || r.k !== shown[i - 1].k) {
          const n = res.filter((q) => q.k === r.k).length
          text((GROUP[r.k] || r.k).toUpperCase(), x + 16, y + 17, { size: 10.5, weight: 700, color: '#9a9890' })
          text(String(n), x + w - 16, y + 17, { size: 11, color: '#6f6d68', align: 'r' })
          y += 30
          gi = 0
        }
        row(r.ic, r.t, r.s, '', `rs${i}`, r.fn, i === sel)
      })
      return y + 30
    }
    const rec = V.convs.filter((c) => !c.fresh).slice(0, 5)
    if (!pan) head('RECENT', '')
    panBg(rec.length)
    rec.forEach((c, i) => {
      row(c.g === 0 ? 'clock' : 'chat', c.title, c.ago || '', '', `cn${i}`, () => select(c.id), false)
    })
    y += 20
    if (pan) {
      // the search panel does one thing: search. With nothing typed it only says what can be found.
      text('Chats, routines, pages, settings, connectors', x, y + 2, { size: 13, color: '#8c8a84' })
      return y + 28
    }
    head('GO TO', '')
    {
      let lx = x
      ;['Connectors', 'Routines', 'Settings'].forEach((n) => {
        const lw = mw(n, 13.5, 500),
          id = `go${n}`
        if (lx + lw > x + w && lx > x) {
          lx = x
          y += 28
        }
        const hv = H_(id)
        text(n, lx, y + 10, { size: 13.5, weight: 500, color: hv ? '#ffffff' : '#a3a19b' })
        if (hv) rect(lx, y + 21, lw, 1, '#a3a19b')
        hit(lx - 4, y - 2, lw + 8, 26, id, () => {
          if (n === 'Settings') openSettings()
          else goPage(n)
        })
        lx += lw + 26
      })
      y += 44
    }
    return y + 40
  }
  const body = (y0, sc) => {
    const r = body0(y0, sc)
    setClip(0, V.H)
    return r
  }
  V.dry = true
  const bot = body(44)
  V.dry = false
  st.fpMax = Math.max(0, bot - V.H + 20)
  st.fpSc = clamp(st.fpSc, 0, st.fpMax)
  body(44, st.fpSc)
  if (st.fpMax > 0) {
    const vh = V.H - 60,
      th = Math.max(30, (vh * vh) / (vh + st.fpMax))
    sbar(V.W - 10, 30, vh, th, st.fpSc / st.fpMax, 'fp')
  }
  fpClose()
}

/** on a phone every pop-up fills the screen: it starts at the top edge (modalBox then draws it edge to edge) */
const PHONE = () => V.W < 700
const modalY = (_h, y) => (PHONE() ? 0 : y)

function modalBox(w, h, y) {
  G.scrim(closeModal, 0)
  if (PHONE()) {
    rect(0, 0, V.W, V.H, '#1d1c1b', { r: 0 })
    hit(0, 0, V.W, V.H, 'mbox', () => {}, { cur: 'default' })
    return 16
  }
  const _x = Math.round(V.cx - w / 2 + (V.SW && st.sbDock ? 0 : 0)),
    xx = V.W >= 760 ? Math.round(clamp(V.INS.x + V.INS.w - w - 6, 8, V.W - w - 8)) : Math.round(V.W / 2 - w / 2)
  const mkv = AN.mk ? AN.mk.v : 1,
    an = V.W >= 760 ? [V.INS.x + V.INS.w, V.INS.y, 60, V.INS.h] : st.mAnchor || [xx + w / 2 - 40, y, 80, 10]
  blob(an, [xx, y, w, h], easeBack(clamp(mkv, 0, 1)), 34, 6, 18, '#1d1c1b', '#1d1c1b', V.W >= 760, 0)
  V.GA *= clamp((mkv - 0.5) * 2.4, 0, 1)
  hit(xx, y, w, h, 'mbox', () => {}, { cur: 'default' })
  return xx
}

export function closeModal() {
  st.modal = null
  if (st.rightWas) {
    st.rightWas = false
    st.right = true // the panel that was open before comes back
  }
  if (st.kb === 'palette') st.kb = null
  dirty()
}

/** every pop-up can be closed with a cross: one that did not draw its own gets it at the top right of the screen */
function ensureClose() {
  if (['mx', 'fpx', 'vwx', 'vwbg', 'setx'].some((id) => V.regions.some((r) => r.id === id))) return
  icon('x', V.W - 30, 28, 16, H_('mxf') ? '#ffffff' : '#a3a19b', 1.5)
  hit(V.W - 46, 12, 32, 32, 'mxf', closeModal)
}

export function drawModal() {
  const m = st.modal
  if (!m) return
  if (MODALS[m.type]) {
    MODALS[m.type](m)
    ensureClose()
    return
  }
  if (m.type === 'palette') {
    const w = Math.min(620, V.W - 32),
      items = paletteItems(),
      h = 62 + Math.max(1, items.length) * 40 + 40,
      y = modalY(h, Math.max(16, V.H * 0.14)),
      x = modalBox(w, h, y)
    icon('search', x + 28, y + 30, 17, '#a3a19b', 1.5)
    icon('x', x + w - 28, y + 30, 16, H_('mx') ? '#f1efe9' : '#a3a19b', 1.5)
    hit(x + w - 42, y + 16, 28, 28, 'mx', closeModal)
    if (st.pal)
      editText(st.pal, x + 50, y + 30, { size: 16, color: '#f1efe9', active: st.kb === 'palette', maxW: w - 120 })
    else {
      text('Search chats and commands…', x + 50 + caretSlot(st.kb === 'palette'), y + 30, {
        size: 16,
        color: '#807e78',
      })
      if (st.kb === 'palette') shapeshifter(x + 50, y + 30, 22, '', 16)
    }
    hit(x, y, w, 60, 'palin', () => {}, { kb: 'palette', cur: 'text' })
    rect(x, y + 60, w, 1, '#343432')
    st.palSel = clamp(st.palSel, 0, Math.max(0, items.length - 1))
    items.forEach((it, i) => {
      const ry = y + 70 + i * 40,
        id = `pal${i}`,
        on = i === st.palSel || H_(id)
      if (on) rect(x + 8, ry - 4, w - 16, 38, '#2d2d2b', { r: 9 })
      icon(it.ic, x + 32, ry + 15, 16, on ? '#f1efe9' : '#a3a19b', 1.4)
      text(it.label, x + 54, ry + 15, { size: 14.5, color: '#e3e1db' })
      if (it.hint) text(it.hint, x + w - 24, ry + 15, { size: 12.5, color: '#8c8a84', align: 'r' })
      hit(x + 8, ry - 4, w - 16, 38, id, () => {
        st.modal = null
        st.kb = null
        it.fn()
        dirty()
      })
    })
    if (!items.length) text('No matches', x + 28, y + 90, { size: 14.5, color: '#8c8a84' })
    text('↑↓ to move   ↵ to run   esc to close', x + 24, y + h - 20, { size: 12, color: '#8c8a84' })
  } else if (m.type === 'artifact') {
    const a = DATA.artifacts.find((z) => z.id === m.id),
      w = Math.min(580, V.W - 32),
      h = 420,
      y = modalY(h, Math.max(16, (V.H - h) / 2 - 10)),
      x = modalBox(w, h, y)
    plane(`artM|${a.id}|${w}`, w - 32, 200, (g) => artArt(g, w - 32, 200, a), x + 16, y + 16)
    text(a.title, x + 24, y + 244, { size: 20, weight: 600, color: '#f1efe9' })
    text(`${a.kind} · updated ${a.upd}`, x + 24, y + 272, { size: 13.5, color: '#8c8a84' })
    const ls = wrap(a.desc, w - 48, 14.5)
    ls.forEach((l, i) => {
      text(l, x + 24, y + 304 + i * 22, { size: 14.5, color: '#c9c7c1' })
    })
    pill(x + 24, y + h - 40, 110, 'Open', true, 'ao', () => {
      toast(`Would open “${a.title}” in a new tab`)
      closeModal()
    })
    pill(x + 146, y + h - 40, 120, justCopied('ac') ? '✓ Copied' : 'Copy link', false, 'ac', () =>
      copyText(`https://zod.app/a/${a.id}`),
    )
    icon('x', x + w - 28, y + 32, 16, '#ffffff', 1.5)
    hit(x + w - 42, y + 18, 28, 28, 'mx', closeModal)
  } else if (m.type === 'file') {
    const w = Math.min(760, V.W - 32),
      h = Math.min(V.H - 48, 520),
      y = modalY(h, (V.H - h) / 2),
      x = modalBox(w, h, y),
      lines = (DATA.fileText[m.name] || '').split('\n')
    icon('file', x + 28, y + 28, 16, '#a3a19b', 1.4)
    text(m.name, x + 46, y + 28, { size: 15, weight: 600, color: '#f1efe9' })
    pill(
      x + w - 118,
      y + 28,
      70,
      justCopied('fc') ? '✓ Copied' : 'Copy',
      false,
      'fc',
      () => copyText(DATA.fileText[m.name] || ''),
      28,
    )
    icon('x', x + w - 28, y + 28, 16, '#a3a19b', 1.5)
    hit(x + w - 42, y + 14, 28, 28, 'mx', closeModal)
    rect(x, y + 52, w, 1, '#343432')
    lines.slice(0, Math.floor((h - 70) / 20)).forEach((l, i) => {
      text(String(i + 1), x + 40, y + 78 + i * 20, { size: 12.5, color: '#6f6d68', fam: MONO, align: 'r' })
      let s = l
      while (mw(s, 12.5, 400, MONO) > w - 90 && s.length > 3) s = s.slice(0, -2)
      text(s, x + 54, y + 78 + i * 20, { size: 12.5, color: '#d2d0ca', fam: MONO })
    })
  } else if (m.type === 'attach') {
    const w = Math.min(480, V.W - 32),
      rows = DATA.attachSamples,
      h = 120 + rows.length * 44,
      y = modalY(h, Math.max(16, (V.H - h) / 2 - 20)),
      x = modalBox(w, h, y)
    text('Attach files', x + 24, y + 32, { size: 17, weight: 600, color: '#f1efe9' })
    icon('x', x + w - 28, y + 32, 16, '#a3a19b', 1.5)
    hit(x + w - 42, y + 18, 28, 28, 'mx', closeModal)
    rows.forEach(([n, s], i) => {
      const ry = y + 64 + i * 44,
        on = st.att.some((a) => a[0] === n),
        id = `at${i}`
      if (H_(id)) rect(x + 8, ry - 4, w - 16, 42, '#2d2d2b', { r: 9 })
      icon('file', x + 32, ry + 17, 16, '#a3a19b', 1.4)
      text(n, x + 52, ry + 17, { size: 14.5, color: '#e3e1db' })
      text(s, x + w - 64, ry + 17, { size: 12.5, color: '#8c8a84', align: 'r' })
      rect(x + w - 46, ry + 7, 20, 20, on ? '#e8b84a' : '#262625', { r: 6, stroke: on ? '#e8b84a' : '#454543' })
      if (on) icon('check', x + w - 36, ry + 17, 12, '#fefefe', 2)
      hit(x + 8, ry - 4, w - 16, 42, id, () => {
        st.att = on ? st.att.filter((a) => a[0] !== n) : st.att.concat([[n, s]])
        dirty()
      })
    })
    pill(x + w - 124, y + h - 36, 100, st.att.length ? `Attach ${st.att.length}` : 'Done', true, 'atd', () => {
      closeModal()
      st.kb = 'input'
      G.focusSink()
    })
  }
}

/* ---------- main frame ---------- */
/* ---------- top bar + main frame ---------- */
export function btn(id, name, x, y, sz, fn, active, color = '#cfcdc7') {
  // no boxes: the icon is just ink on the surface that brightens under the pointer (amber while its panel is open)
  icon(name, x, y, sz, active ? '#e8b84a' : H_(id) ? '#f1efe9' : color, 1.5)
  hit(x - 14, y - 14, 28, 28, id, fn)
}

/* the ZOD mark: the hexagon with its bowed triangle, morphing into other shapes every few seconds (logoMorph.js, the same loop the old app ran) */
const LOGO = { n: 0, p: null, word: new Path2D(WORD_D) }

runMarkLoop(
  ({ outerPts, innerPts }) => {
    LOGO.p = new Path2D(markPathD(outerPts, innerPts))
    LOGO.n++
    dirty()
  },
  { reducedMotion: reduced() },
)

/* the tab icon plays the same mark animation, plate and mark in the theme's colours (as the old app did) */
startFaviconAnimation(() => ({ bg: T('#1d1c1b'), fg: T('#e8b84a') }))

function logoMark(x, y, s) {
  return plane(
    `logo|${s}|${LOGO.n}`,
    s,
    s,
    (g) => {
      const sc = (s * 0.94) / 330
      g.save()
      g.translate(s / 2 - 256 * sc, s / 2 - 256 * sc)
      g.scale(sc, sc)
      g.fillStyle = T('#e8b84a')
      g.fill(LOGO.p, 'evenodd')
      g.restore()
    },
    x - s / 2,
    y - s / 2,
  )
}

/* the mark and the ZOD lettering, as one picture, h pixels tall; x is its left edge, y its middle */
export function logoWord(x, y, h, opacity = 1, scale = 1) {
  const w = Math.round((h * 458) / 174.3693)
  const m = plane(
    `word|${h}|${LOGO.n}`,
    w,
    h,
    (g) => {
      const k = h / 174.3693
      g.scale(k, k)
      g.translate(-4.0365 - 455.5703, -3.7214 - 140.9014)
      g.fillStyle = T('#e8b84a')
      g.save()
      g.transform(0.47687, 0, 0, 0.47687, 413.8273, 109.8124)
      g.fill(LOGO.p, 'evenodd')
      g.restore()
      g.save()
      g.transform(2.379774, 0, 0, 2.379774, 640, 157.647842)
      g.fill(LOGO.word)
      g.restore()
    },
    x,
    y - h / 2,
  )
  if (m) {
    m.material.opacity *= opacity
    m.scale.set(scale, scale, 1)
  }
  return w
}

export function rightLayout() {
  const items = []
  // no panel tabs any more: the bell (and the window buttons of the desktop app) are all that is on the right
  // the connection icon (the daemon, and Chrome through it) sits right before the bell
  if (V.W >= 700) {
    items.push({ k: 'daemon' }, { k: 'bell' })
    if (V.W >= 1000 && (!LIVE || NATIVE())) items.push({ k: 'win', n: 0 }, { k: 'win', n: 1 }, { k: 'win', n: 2 })
  } else items.push({ k: 'daemon' }, { k: 'bell' })
  // the unread count sits right beside the bell, on its right: the bell moves left to make room, so the count never touches the window's edge or the next button
  const room = (st.notes || []).some((n) => n.unread) ? 23 : 0
  const bellAt = items.findIndex((it) => it.k === 'bell')
  items.forEach((it, j) => {
    // the bell and whatever sits before it (the connection icon) move left together, so the count never lands on a neighbour
    it.x = V.W - 22 - 32 * (items.length - 1 - j) - (j <= bellAt ? room : 0)
  })
  return { items, start: items[0].x - 16 }
}

Object.assign(G, { btn, closeModal, logoMark, logoWord, modalBox, modalY, rightLayout })

// search is a side panel like the others
MODALS.viewer = drawViewer

MODALS.search = (m) =>
  G.panelShell(
    {
      ...m,
      fit: () => {
        const n = Math.min(st.q ? searchResults()?.length || 0 : 5, 8)
        return 130 + Math.max(1, n) * 50 + (st.q ? 0 : 40)
      },
    },
    drawSearchPage,
  )
