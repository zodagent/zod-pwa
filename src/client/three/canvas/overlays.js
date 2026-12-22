import * as THREE from 'three'
import { contextParts } from '../zodLive.js'
import { conv, dirty, H_, msgsOf, select, st } from './appState.js'
import { caretSlot, editText, shapeshifter } from './caret.js'
import { convMenu } from './chatActions.js'
import { blob, mw, recentAnchor, rect, text, tipFlat } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { CX } from './mainLayout.js'
import { newChat } from './newChat.js'
import { goPage } from './pageWidgets.js'
import { AN, anim, MONO, setClip, withFx } from './renderCore.js'
import { GOLD } from './settingsNetwork.js'
import { isFull, openSearch } from './settingsPage.js'
import { G, V } from './shared.js'
import { clamp } from './uiControls.js'

export function drawSideRail() {
  const cxr = Math.round(V.SBW / 2)
  const btn2 = (id, y, ic, tip, fn, on) => {
    const hv = H_(id)
    if (on) rect(0, y - 9, 2.5, 18, '#e8b84a', { r: 1.25 })
    icon(ic, cxr, y, 18, hv || on ? '#f1efe9' : '#8c8a84', 1.4)
    hit(cxr - 20, y - 18, 40, 36, id, fn)
    const kt = anim(`tt${id}`, hv ? 1 : 0, 14)
    if (kt > 0.03) {
      const tw = mw(tip, 12.5, 500) + 22,
        tx = V.SBW
      tipFlat([tx, y - 14, tw, 28], kt, '#1d1c1b')
      withFx({ a: clamp((kt - 0.5) * 2.2, 0, 1) }, () =>
        text(tip, tx + 14, y, { size: 12.5, weight: 500, color: '#f1efe9' }),
      )
    }
  }
  btn2('rn', 66, 'plus', 'New session  Alt N', () => newChat())
  btn2('rs', 104, 'search', 'Search  Ctrl K', () => openSearch())
  rect(cxr - 14, 128, 28, 1, '#33332f')
  // every chat is on the rail: it scrolls under the pointer (wheel, or just rest it near the top or bottom of the list)
  const list = V.convs.filter((c) => !c.fresh && !c.parent),
    top0 = 140,
    bot0 = V.H - 130
  st.sideMax = Math.max(0, 156 + list.length * 34 - 14 - bot0)
  st.sideSc = clamp(st.sideSc, 0, st.sideMax)
  const tips = []
  setClip(top0, bot0, 6)
  list.forEach((c, i) => {
    const y = 156 + i * 34 - st.sideSc
    if (y < top0 - 20 || y > bot0 + 20) return
    const id = `rc${c.id}`,
      on = c.id === st.sel && st.view === 'chat',
      hv = H_(id)
    // minimal: no boxes; the open chat gets a thin marker on the edge, everything else is just a quiet letter that brightens under the pointer
    if (on) rect(0, y - 9, 2.5, 18, '#e8b84a', { r: 1.25 })
    if (on && st.busy)
      text(G.BRL[Math.floor(performance.now() / 80) % G.BRL.length], cxr, y, {
        size: 16,
        fam: MONO,
        color: '#e8b84a',
        align: 'c',
      })
    else {
      // each kind of chat keeps its own mark here too (chat, routine, group, sub-agent), quiet until pointed at or open
      const kind = { schedule: ['clock', '#d99a1f'], group: ['users', '#8c8a84'], sub: ['branch', '#8c8a84'] }[
        c.kind
      ] || ['chat', '#8c8a84']
      icon(kind[0], cxr, y, 15, on || hv ? '#f1efe9' : kind[1], 1.5)
    }
    hit(cxr - 18, y - 17, 36, 34, id, () => select(c.id), { ctx: () => convMenu(c.id, V.SBW + 6, y) })
    const kt = anim(`tt${id}`, hv ? 1 : 0, 14)
    if (kt > 0.03) tips.push([c.title, y, kt])
  })
  setClip(0, V.H)
  // the labels are drawn after the list, outside its clip, so the list's soft edge never blurs them
  tips.forEach(([title, y, kt]) => {
    let t = title
    while (mw(t, 12.5, 500) > 260 && t.length > 4) t = t.slice(0, -2)
    const tw = mw(t, 12.5, 500) + 22
    tipFlat([V.SBW, y - 14, tw, 28], kt, '#1d1c1b')
    withFx({ a: clamp((kt - 0.5) * 2.2, 0, 1) }, () =>
      text(t, V.SBW + 14, y, { size: 12.5, weight: 500, color: '#f1efe9' }),
    )
  })
  btn2('rx', V.H - 108, 'gear', 'Settings', () => {
    G.openSettings()
    dirty()
  })
  btn2('rm', V.H - 70, 'chevR', 'Expand sidebar', () => {
    st.sbMini = false
    dirty()
  })
  // Settings, in the rail too (there is no user or account)
  btn2('rset', V.H - 34, 'gear', 'Settings', () => goPage('Settings'))
}

function drawRightRail() {
  const x0 = V.W - V.RPW,
    cxr = x0 + Math.round(V.RPW / 2)
  const b2 = (id, y, ic, tip, fn) => {
    const hv = H_(id)
    icon(ic, cxr, y, 17, hv ? '#f1efe9' : '#8c8a84', 1.4)
    hit(cxr - 18, y - 17, 36, 34, id, fn)
    const kt = anim(`tq${id}`, hv ? 1 : 0, 14)
    if (kt > 0.03) {
      const tw = mw(tip, 12.5, 500) + 22,
        tx = x0 - tw
      tipFlat([tx, y - 14, tw, 28], kt, '#1d1c1b', 'r')
      withFx({ a: clamp((kt - 0.5) * 2.2, 0, 1) }, () =>
        text(tip, tx + 11, y, { size: 12.5, weight: 500, color: '#f1efe9' }),
      )
    }
  }
  b2('qm', 72, 'chevL', 'Expand panel', () => {
    st.rpMini = false
    dirty()
  })
  rect(cxr - 14, 96, 28, 1, '#33332f')
  b2('qe', 126, 'term', 'Environment', () => {
    st.rpMini = false
    st.rightSc = 0
    dirty()
  })
  const ctx = contextParts(
    msgsOf(st.sel),
    CX.servers.filter((v) => v.status === 'connected'),
    CX.win,
    conv(st.sel)?.ctx || 0,
  )
  b2('qc', 168, 'box', `Context  ${ctx.pct}% used`, () => {
    st.rpMini = false
    st.rightSc = 160
    dirty()
  })
  b2('qn', 210, 'plug', 'Connectors', () => {
    st.rpMini = false
    st.rightSc = 640
    dirty()
  })
  const my = 270,
    mh = Math.max(60, V.H - 460)
  rect(cxr - 3, my, 6, mh, '#33332f', { r: 3 })
  const fh = Math.max(3, Math.round(mh * (ctx.pct / 100)))
  rect(cxr - 3, my + mh - fh, 6, fh, '#4f86e8', { r: 3 })
  text(`${ctx.pct}%`, cxr, my + mh + 16, { size: 11.5, weight: 600, color: '#a3a19b', align: 'c' })
  b2('qk', V.H - 64, 'diff', 'Compact conversation', () => {
    st.rpMini = false
    st.rightSc = 600
    dirty()
  })
}

export function menuState() {
  if (st.menu && !st.menu.id) {
    st.menu.id = ++V.menuSeq
    st.menu.anchor = st.menu.anchor0 || recentAnchor(st.menu.x, st.menu.y, 190) || [st.menu.x - 3, st.menu.y - 3, 6, 6]
  }
  if (st.menu) st.mnGhost = st.menu
  const m = st.mnGhost
  if (!m) return null
  const open = st.menu === m
  if (!m.t0) m.t0 = performance.now()
  let k
  if (open) {
    const t = (performance.now() - m.t0) / 1000,
      z = 0.5,
      wn = 15,
      wd = wn * Math.sqrt(1 - z * z)
    k = 1 - Math.exp(-z * wn * t) * (Math.cos(wd * t) + ((z * wn) / wd) * Math.sin(wd * t))
    AN[`mb${m.id}`] = { v: k, t: 1, sp: 15, n: performance.now() }
    if (t < 1.4) dirty()
  } else k = anim(`mb${m.id}`, 0, 15)
  if (!open && k < 0.02) {
    st.mnGhost = null
    return null
  }
  const an = m.anchor
  let w = Math.max(m.fixed || 190, m.card ? Math.max(mw(m.card[0], 14, 600) + 72, mw(m.card[1], 12) + 72) : 0)
  m.items.forEach((it) => {
    if (!it.hd)
      w = Math.max(
        w,
        mw(it.label, 14) + (it.ic ? 70 : 40) + (it.hint ? mw(it.hint, 12) + 20 : 0) + (it.on ? 22 : 0),
        it.sub ? mw(it.sub, 12) + (it.ic ? 70 : 40) + (it.on ? 22 : 0) : 0,
      )
  })
  let head = m.head || m.items.find((it) => it.ic === 'check')?.label || null
  if (an[2] * an[3] < 300 || an[3] > 80) head = null
  const srch = m.items.filter((i) => !i.hd).length > 8 ? 42 : 0,
    card = m.card ? 58 : 0,
    src = m.q ? m.items.filter((it) => !it.hd && it.label.toLowerCase().includes(m.q.toLowerCase())) : m.items
  m.src = src
  const availH = an[2] > 70 ? (an[1] > V.H * 0.5 ? an[1] + an[3] - 50 : V.H - an[1] - 24) : V.H - 120,
    maxN = Math.max(3, Math.floor((Math.min(V.H - 120, availH) - srch - card - 24) / 30))
  m.off = clamp(m.off || 0, 0, Math.max(0, src.length - maxN))
  const vis = src.slice(m.off, m.off + maxN)
  let acc = 0
  m.pos = vis.map((it) => {
    if (it.sep) acc += 10
    if (it.hd) acc += 6
    const yy0 = acc
    acc += it.hd ? 24 : it.sub ? 48 : 30
    return yy0
  })
  m.srch = srch
  m.cardH = card
  const h = acc + 18 + srch + card + (src.length ? 0 : 30),
    cxm = an[0] + an[2] / 2
  let c0 = 0,
    c1 = V.W
  if (V.SPLIT) {
    if (cxm < V.W - V.CPW) {
      c0 = 8
      c1 = V.W - V.CPW - 6
    } else {
      c0 = V.INS.x
      c1 = V.INS.x + V.INS.w
    }
  } else if (!isFull()) {
    if (V.SW > 0 && cxm < V.SW) {
      c0 = 0
      c1 = V.SW
    } else if (V.RW > 0 && cxm > V.MR) {
      c0 = V.MR
      c1 = V.W
    } else {
      c0 = V.INS.x
      c1 = V.INS.x + V.INS.w
    }
  }
  w = clamp(Math.max(w, an[2] + 28), 120, Math.max(120, c1 - c0 - 8))
  const down = an[1] + an[3] + 14 + h <= V.H,
    bx = clamp(an[0] - (w - an[2]) / 2, c0 + 4, Math.max(c0 + 4, c1 - w - 4)),
    by = down ? (head ? an[1] : an[1] + an[3] - 6) : an[1] - h + 6
  if (!down) head = null
  const bodyH = head ? an[3] + h - 6 : h
  const main = c0 === V.INS.x && c1 === V.INS.x + V.INS.w && !isFull(),
    lim = down
      ? main && (st.view === 'chat' || V.SPLIT) && st.cg
        ? st.cg.top - 16
        : c1 === (V.SW > 0 ? V.SW : -1)
          ? V.SVB
          : V.H
      : 64
  const sbX = st.sidebar ? Math.max(V.SW, V.SBW) : 0,
    rpX = st.right ? Math.max(V.RW, V.RPW) : 0,
    inSb = sbX > 0 && an[0] + an[2] / 2 < sbX && an[0] < sbX,
    inRp = rpX > 0 && an[0] + an[2] / 2 > V.W - rpX
  if (an[2] > 70 && (inSb || inRp)) {
    const ws = Math.max(210, Math.min(w, 300)),
      left = inSb,
      SW_ = sbX,
      MR_ = V.W - rpX,
      bxo = left ? SW_ + 10 : Math.max(8, MR_ - ws - 10),
      byo =
        an[1] + an[3] / 2 < V.H * 0.5
          ? clamp(an[1] - 8, 46, Math.max(46, V.H - h - 8))
          : clamp(an[1] + an[3] - h, 46, Math.max(46, V.H - h - 8))
    return {
      m,
      open,
      k,
      an,
      w: ws,
      h,
      vis,
      bx: bxo,
      by: byo,
      down: true,
      c0,
      c1,
      lim,
      head: null,
      bodyH: h,
      side: true,
    }
  }
  const nearBottom = an[1] > V.H - 100 && an[2] <= 400
  if (an[2] * an[3] < 120 || st.view === 'Home' || nearBottom) {
    const wf = Math.max(190, Math.min(w, 300)),
      bxf = clamp(an[0] + an[2] / 2 > V.W * 0.55 ? an[0] + an[2] - wf : an[0], 8, V.W - wf - 8)
    let byf = an[1]
    if (nearBottom) byf = an[1] - h - 10
    if (st.view === 'Home' && an[3] < 20) byf = an[1] - h - 8
    if (st.view === 'Home' && an[3] >= 20) byf = an[1] + an[3] / 2 > V.H * 0.5 ? an[1] - h - 8 : an[1] + an[3] + 8
    return {
      m,
      open,
      k,
      an,
      w: wf,
      h,
      vis,
      bx: bxf,
      by: clamp(byf, 8, V.H - h - 8),
      down: true,
      c0,
      c1,
      lim,
      head: null,
      bodyH: h,
      side: true,
    }
  }
  const side = an[2] < 70 && an[3] < 70 && an[2] * an[3] >= 120
  if (side) {
    const ws = Math.max(190, Math.min(w, 300)),
      bxs = an[0] + an[2] + 10 + ws <= V.W - 8 ? an[0] + an[2] + 10 : Math.max(8, an[0] - ws - 10),
      bys = clamp(an[1] - 8, 8, V.H - h - 8)
    return {
      m,
      open,
      k,
      an,
      w: ws,
      h,
      vis,
      bx: bxs,
      by: bys,
      down: true,
      c0,
      c1,
      lim,
      head: null,
      bodyH: h,
      side: true,
    }
  }
  return { m, open, k, an, w, h, vis, bx, by, down, c0, c1, lim, head, bodyH, side: false }
}

export function drawOverlay() {
  const ms = st.ms
  if (ms) {
    const { m, open, k, an, w, vis, bx, by, head, bodyH } = ms
    if (open)
      hit(
        0,
        0,
        V.W,
        V.H,
        'bd',
        () => {
          st.menu = null
          dirty()
        },
        { cur: 'default' },
      )
    const sv = V.NOHIT,
      sn = V.NOSHIFT
    V.NOSHIFT = true
    if (!open) V.NOHIT = true
    const rowSide = ms.side && an[3] >= 20 && an[2] > 70
    const anD = ms.side && !rowSide && an[3] < 20 ? [bx + w / 2 - 2, by + bodyH - 6, 4, 4] : an
    if (head) {
      blob(
        anD,
        [bx, by, w, bodyH],
        clamp(k, 0, 1.12),
        0,
        Math.min(14, anD[3] / 2),
        16,
        '#2b2a28',
        '#2b2a28',
        false,
        ms.side && !rowSide && an[3] >= 20 ? 9 : 0,
      )
    } else {
      // a plain menu: one rounded card that fades in beside what opened it, with no dark bridge or halo joining the two
      withFx({ a: clamp(k * 1.6, 0, 1), dy: (1 - clamp(k, 0, 1)) * 6 }, () => {
        rect(bx, by, w, bodyH, '#222120', { r: 8 })
      })
    }
    if (head) {
      text(head, bx + 16, an[1] + an[3] / 2, { size: 14, color: '#f1efe9' })
      icon('chevU', bx + w - 20, an[1] + an[3] / 2, 12, '#cfcdc7', 1.6)
    }
    withFx({ a: clamp((k - 0.5) * 2.4, 0, 1) }, () => {
      const b0 = by + (head ? an[3] : 0) + (ms.down ? 12 : 4) - (head ? 6 : 0)
      if (m.srch) {
        const fy = b0 + ms.m.cardH,
          foc = st.kb === 'field' && st.field && st.field.obj === m
        rect(bx + 10, fy, w - 20, 32, '#1f1e1d', { r: 16, stroke: foc ? '#6a6965' : '#3a3936' })
        icon('search', bx + 28, fy + 16, 13, '#8c8a84', 1.5)
        if (m.q) {
          editText(m.q, bx + 44, fy + 16, { size: 13.5, color: '#efede7', active: foc, maxW: w - 80 })
        } else {
          text('Search…', bx + 44 + caretSlot(foc), fy + 16, { size: 13.5, color: '#807e78' })
          if (foc) shapeshifter(bx + 45, fy + 16, 16, '', 13.5)
        }
        hit(
          bx + 10,
          fy,
          w - 20,
          32,
          'msq',
          () => {
            st.kb = 'field'
            st.field = { obj: m, key: 'q' }
            G.focusSink()
          },
          { kb: 'field', cur: 'text' },
        )
      }
      if (!m.src.length)
        text('No matches', bx + w / 2, b0 + m.cardH + m.srch + 12, { size: 13, color: '#8c8a84', align: 'c' })
      vis.forEach((it, i) => {
        const yy = b0 + m.cardH + m.srch + m.pos[i],
          id = `mi${i}`,
          rh = it.sub ? 46 : 30
        if (it.hd) {
          text(it.hd, bx + 18, yy + 12, { size: 10.5, weight: 700, color: '#7d7b75' })
          return
        }
        if (it.sep) rect(bx + 14, yy - 6, w - 28, 1, '#3a3936')
        const hv = H_(id) // a pointed-at line turns white (red for a dangerous one): no box
        if (it.ic)
          icon(it.ic, bx + 24, yy + rh / 2, 15, it.danger ? '#e5534b' : it.on ? GOLD : hv ? '#ffffff' : '#8c8a84', 1.4)
        text(it.label, bx + (it.ic ? 44 : 16), yy + (it.sub ? 15 : 15), {
          size: 14,
          weight: it.on ? 600 : 400,
          color: it.danger ? (hv ? '#ff8a82' : '#c0605a') : it.on ? GOLD : hv ? '#ffffff' : '#bdbbb5',
        })
        if (it.sub) text(it.sub, bx + (it.ic ? 44 : 16), yy + 33, { size: 12, color: '#8c8a84' })
        if (it.hint) text(it.hint, bx + w - 16, yy + rh / 2, { size: 12, color: '#7d7b75', align: 'r' })
        if (it.on) icon('check', bx + w - 22, yy + rh / 2, 14, GOLD, 2)
        hit(bx + 5, yy, w - 10, rh, id, () => {
          st.menu = null
          st.kb = null
          it.fn()
          dirty()
        })
      })
    })
    V.NOSHIFT = sn
    V.NOHIT = sv
  }
  const f = st.fb
  if (f) {
    const t = (performance.now() - f.t0) / 1000,
      dur = f.dur || (f.act ? 4.5 : 1.9)
    if (t > dur + 0.5) {
      st.fb = null
      return
    }
    dirty()
    let k
    if (t < dur) {
      const z = 0.5,
        wn = 16,
        wd = wn * Math.sqrt(1 - z * z)
      k = 1 - Math.exp(-z * wn * t) * (Math.cos(wd * t) + ((z * wn) / wd) * Math.sin(wd * t))
    } else k = clamp(1 - (t - dur) / 0.45, 0, 1)
    const an = f.an,
      COL = { success: '#2f8f5b', danger: '#c9392f', warning: '#b9801a', info: '#3a3936' }[f.kind],
      IC = { success: 'checkc', danger: 'xcirc', warning: 'warn', info: 'info' }[f.kind]
    const tw = mw(f.msg, 13.5, 600) + (f.act ? 70 : 0) + 58,
      w2 = Math.max(an[2], tw),
      h2 = Math.max(an[3], 34),
      x = clamp(an[0] + an[2] / 2 - w2 / 2, 8, V.W - w2 - 8),
      y = clamp(an[1] + an[3] / 2 - h2 / 2, 8, V.H - h2 - 8),
      sn = V.NOSHIFT
    V.NOSHIFT = true
    blob(
      an,
      [x, y, w2, h2],
      clamp(k, 0, 1.14),
      10 * Math.sin(Math.PI * clamp(k, 0, 1)),
      Math.min(12, an[3] / 2),
      Math.min(17, h2 / 2),
      COL,
      COL,
    )
    withFx({ a: clamp((k - 0.5) * 2.4, 0, 1) }, () => {
      icon(IC, x + 22, y + h2 / 2, 17, '#ffffff', 1.6)
      text(f.msg, x + 40, y + h2 / 2, { size: 13.5, weight: 600, color: '#ffffff' })
      if (f.act) {
        text('Undo', x + w2 - 18, y + h2 / 2, {
          size: 13.5,
          weight: 700,
          color: H_('undo') ? '#ffffff' : '#fde8d8',
          align: 'r',
        })
        hit(x + w2 - 70, y, 70, h2, 'undo', () => {
          const ta = f.act
          st.fb = null
          ta()
          dirty()
        })
      }
    })
    V.NOSHIFT = sn
  }
}

export function drawPlayHud() {
  rect(0, 0, V.W, V.H, '#000000', { opacity: 0.8 })
  V.regions = []
  text('Zod Play', V.W / 2, 46, { size: 22, weight: 600, color: '#f1efe9', align: 'c' })
  text(
    'Drag and throw cards   ·   Double-click to shatter   ·   Hold Shift and drag across a card to melt it   ·   Space shatters all   ·   R resets',
    V.W / 2,
    78,
    { size: 13, color: '#a3a19b', align: 'c' },
  )
  const hv = H_('pclose')
  rect(V.W - 112, 22, 88, 34, hv ? '#33332f' : '#262625', { r: 17, stroke: '#454543' })
  text('Close  Esc', V.W - 68, 39, { size: 13, weight: 500, color: '#e3e1db', align: 'c' })
  hit(V.W - 112, 22, 88, 34, 'pclose', G.stopPlay)
  text(`${Math.round(st.fps)} fps`, 24, 39, { size: 13, fam: MONO, color: st.fps > 50 ? '#4ec27a' : '#f59e0b' })
  text(`${G.play.live} pixels`, 24, 60, { size: 12, fam: MONO, color: '#8c8a84' })
}

/* ---------- effects: confetti, cursor glow, 3D hero ---------- */
export const CONF = 500,
  conf = {
    n: 0,
    x: new Float32Array(CONF),
    y: new Float32Array(CONF),
    vx: new Float32Array(CONF),
    vy: new Float32Array(CONF),
    life: new Float32Array(CONF),
    s: new Float32Array(CONF),
  }

export const confGeo = new THREE.BufferGeometry()

confGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CONF * 3), 3))

confGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(CONF * 3), 3))

Object.assign(G, { drawRightRail })
