import { button } from './agentBlocks.js'
import { dirty, H_, msgsOf, st } from './appState.js'
import { flip, MIR, runsRtl } from './bidi.js'
import { toast } from './chatActions.js'
import { attRowH } from './chatImages.js'
import { compGeom } from './composerAndMarkdown.js'
import { disc, font, LDRE, meas, mw, rect, runs, slidePill, text } from './drawPrimitives.js'
import { DATA, hit } from './hitRegions.js'
import { AN, anim, DS, ELB, MONO, mixHex, SANS } from './renderCore.js'
import { G, V } from './shared.js'

st.stick = true

st.edit = null

st.cg = null

Object.values(st.msgs).forEach((l) => {
  l.forEach((m) => {
    if (m.r === 'a') {
      m.thinking = false
      m.shown = m.t ? m.t.length : 0
    }
  })
})

/* ---------- layout ---------- */
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v))

export const mx = (o) => (o < 1010 ? V.cx + (o - 1010) + (736 - V.CW) / 2 : V.cx + (o - 1010) - (736 - V.CW) / 2)

export function layout() {
  V.SPLIT = G.isFull() && V.W >= 900 && !st.cpHide
  V.CPW = V.SPLIT ? clamp(st.cpW || Math.round(V.W * 0.34), 340, Math.min(640, V.W - 460)) : 0
  st.sbW = clamp(st.sbW, 240, 560)
  st.rpW = clamp(st.rpW, 260, 560)
  const sbE = st.sbMini ? 46 : st.sbW,
    rpE = st.rpMini ? 56 : st.right && st.tab >= 2 ? Math.max(st.rpW, 460) : st.rpW, // the settings, wallpapers and shortcuts get a wider panel
    sbD = V.W >= 1000,
    // docking is decided by the panel's usual width: the wider Settings panel must not flip it (that closed the panel it had just opened)
    rpD = V.W >= (sbD ? sbE : 0) + (st.rpMini ? 56 : st.rpW) + 640
  if (st.sbDock !== sbD) {
    delete AN.sbk
    delete AN.sbo
  }
  if (st.rpDock !== rpD) {
    delete AN.rpk
    delete AN.rpo
  }
  // the sidebar follows its dock: open when there is room for it beside the chat (also the first time: a page that is opened or refreshed always starts with it open), closed as an overlay on a narrow window
  if (st.sbDock !== sbD) st.sidebar = sbD
  if (st.rpDock !== undefined && st.rpDock !== rpD) st.right = rpD && st.right
  st.sbDock = sbD
  st.rpDock = rpD
  const phone = V.W < 700
  V.SBW = sbD ? sbE : phone ? V.W : Math.min(st.sbW, V.W - 48)
  V.RPW = rpD ? rpE : phone ? V.W : Math.min(st.right && st.tab >= 2 ? Math.max(st.rpW, 460) : st.rpW, V.W - 48)
  const sbk = anim('sbk', st.sidebar && sbD ? 1 : 0, 12),
    // the Context, Terminal and Files panels belong to a chat; the bell's notifications, the settings, the wallpapers and the shortcuts open anywhere
    rpk = anim('rpk', st.right && rpD && (st.view === 'chat' || st.tab >= 1) ? 1 : 0, 12)
  V.SW = Math.round(V.SBW * ELB(sbk))
  V.RW = Math.round(V.RPW * ELB(rpk))
  V.MR = V.W - V.RW
  V.SVB = Math.max(300, V.H - 88)
  V.VB = V.SVB
  if (V.SPLIT) {
    V.SW = 0
    V.RW = 0
    V.MR = V.W
  }
  const ix = V.SPLIT ? V.W - V.CPW + 6 : V.SW ? V.SW + 6 : 8,
    ix1 = V.RW ? V.MR - 6 : V.W - 8
  const iy = !V.SPLIT && V.RW > 0 && V.RPW > 0 ? Math.round(40 - 32 * (V.RW / V.RPW)) : 40
  V.INS = { x: ix, y: iy, w: Math.max(200, ix1 - ix), h: V.H - iy - 8 }
  // the message navigator (the ruler in the right gutter) is for a wide screen: on a phone it would take a bite out of the narrow chat
  st.gut =
    !phone && (st.view === 'chat' || V.SPLIT) && st.navItems && st.navItems.length >= 3 && st.chatMax > 40 ? 44 : 0
  V.cx = V.INS.x + V.INS.w / 2
  const maxW = clamp(Number(st.chatW) || 767, 480, 1200) // the chat width the person dragged
  V.CW = clamp(Math.min(maxW, V.INS.w - 20) - 36 - st.gut, 240, maxW - 36)
  V.TW = V.CW + 4
  st.cg = compGeom()
  // the chat runs almost to the bottom edge while the composer is a notch, and makes room (smoothly) whenever the composer opens,
  // so an open composer never covers the last message
  const cres = AN.cstrip ? AN.cstrip.v : 0,
    ctop = Math.round(V.H - 52 + (st.cg.top - (V.H - 52)) * cres)
  V.VB = Math.max(300, ctop - Math.round(4 + 8 * cres) - attRowH() - (st.edit != null ? 34 : 0))
}

st.heroes = []

/* ---------- small ui components ---------- */
/** The switch: a slim 32 x 18 track, a white knob that slides with a small margin; the track takes the accent when on. x is its left edge. */
export function toggle(x, y, on, id, fn) {
  const k = anim(`tg${id}`, on ? 1 : 0, 16),
    hv = H_(id),
    kx = x + 3 + 14 * clamp(k, 0, 1)
  rect(x, y - 9, 32, 18, mixHex(hv ? mixHex(DS.lineStrong, DS.text, 0.12) : DS.lineStrong, DS.accent, clamp(k, 0, 1)), {
    r: 9,
  })
  rect(kx, y - 6, 12, 12, '#fefefe', { r: 6 })
  hit(x - 6, y - 14, 44, 28, id, fn)
}

function chip(x, y, label, active, id, fn) {
  const w = mw(label, 13.5, 500) + 22,
    hv = H_(id)
  if (active) {
    const grp = `tab:${id.endsWith(label) ? id.slice(0, -label.length) : id}`
    slidePill(grp, x + 4, y + 13, w - 8, 2, 1, DS.accent)
  }
  text(label, x + 11, y, {
    size: 13.5,
    weight: active ? 600 : 500,
    color: active ? '#f4f2ec' : hv ? '#e3e1db' : '#8f8d87',
  })
  hit(x, y - 14, w, 28, id, fn)
  return w - 2
}

export function pill(x, y, w, label, primary, id, fn, h = 32, busy = false) {
  button(x, y - h / 2, w, h, label, primary ? 'primary' : 'secondary', id, fn, {
    busy: busy || LDRE.test(String(label)),
  })
}

export function slider(x, y, w, val, min, max, id, key, obj, step) {
  const t = (val - min) / (max - min)
  rect(x, y - 2, w, 4, '#3b3b39', { r: 2 })
  rect(x, y - 2, w * t, 4, '#e8b84a', { r: 2 })
  const hv = H_(id) || (st.drag && st.drag.id === id)
  disc(x + w * t, y, hv ? 9 : 7.5, '#fefefe')
  hit(x - 10, y - 14, w + 20, 28, id, () => {}, {
    drag: 'slider',
    cur: 'ew-resize',
    slider: { x: x + V.OX, w, min, max, key, obj, step },
  })
}

/* ---------- chat flow ---------- */
const WRC = new Map()

export function wrap(str, maxW, size, fam) {
  const wk = `${maxW}|${size}|${fam || ''}|${str}`,
    wc = WRC.get(wk)
  if (wc) return wc.slice()
  const res = wrap0(str, maxW, size, fam)
  if (WRC.size > 3000) WRC.clear()
  WRC.set(wk, res)
  return res.slice()
}

function wrap0(str, maxW, size, fam) {
  meas.font = font(size, 400, fam || SANS)
  const words = str.split(/\s+/),
    lines = []
  let cur = ''
  const put = (w) => {
    const t = cur ? `${cur} ${w}` : w
    if (meas.measureText(t).width > maxW && cur) {
      lines.push(cur)
      cur = w
    } else cur = t
  }
  words.forEach((w) => {
    // a word wider than the line (a long link, a path) is cut into pieces that fit
    if (meas.measureText(w).width <= maxW || maxW < 20) {
      put(w)
      return
    }
    let piece = ''
    for (const ch of w) {
      if (meas.measureText(piece + ch).width > maxW && piece) {
        put(piece)
        lines.push(cur)
        cur = ''
        piece = ''
      }
      piece += ch
    }
    if (piece) put(piece)
  })
  if (cur) lines.push(cur)
  return lines
}

const runW = (t, size = 15, fam = SANS) => {
  const mono = t.k === 'code'
  return (
    mw(t.t, mono ? size - 1.5 : size, t.k === 'b' ? 600 : t.k === 'i' ? 'italic 400' : 400, mono ? MONO : fam) +
    (mono ? 12 : 0)
  )
}

const isSp = (t) => /^\s+$/.test(t.t)

/** Same runs, same width: the wrapped lines are reused. A 65k-word paragraph was re-wrapped on every frame (twice a frame: measure + draw). */
const RFC = new WeakMap()
export function reflow(lines, maxW, size = 15, fam = SANS) {
  const k = `${maxW}|${size}|${fam}`
  // the caller passes a fresh `[runs]` array each time, so key on the runs array inside it: mdBlocks now hands back the same array for the same text
  const id = lines.length === 1 ? lines[0] : lines
  let m = RFC.get(id)
  if (m) {
    const hit = m.get(k)
    if (hit) return hit
  } else {
    m = new Map()
    RFC.set(id, m)
  }
  const out = reflow0(lines, maxW, size, fam)
  if (m.size > 8) m.clear()
  m.set(k, out)
  return out
}

function reflow0(lines, maxW, size = 15, fam = SANS) {
  const toks = []
  lines.forEach((l, li) => {
    l.forEach((p) => {
      const o = typeof p === 'string' ? { t: p } : p
      if (o.k === 'code') toks.push({ ...o })
      else
        o.t
          .split(/(\s+)/)
          .filter(Boolean)
          .forEach((w) => {
            toks.push({ ...o, t: w })
          })
    })
    if (li < lines.length - 1) toks.push({ t: ' ' })
  })
  /* a word wider than the line (a URL, a JSON string, a path) is cut to fit instead of running out of the bubble */
  const fit = []
  toks.forEach((t) => {
    if (isSp(t) || runW(t, size, fam) <= maxW) {
      fit.push(t)
      return
    }
    let rest = t.t
    while (rest) {
      let n = Math.max(1, Math.min(rest.length, Math.floor((rest.length * maxW) / runW({ ...t, t: rest }, size, fam))))
      while (n > 1 && runW({ ...t, t: rest.slice(0, n) }, size, fam) > maxW) n--
      fit.push({ ...t, t: rest.slice(0, n) })
      rest = rest.slice(n)
    }
  })
  const out = []
  let cur = [],
    w = 0
  const flush = () => {
    while (cur.length && isSp(cur[cur.length - 1])) cur.pop()
    if (cur.length) out.push(cur)
    cur = []
    w = 0
  }
  fit.forEach((t) => {
    const sp = isSp(t),
      tw = runW(t, size, fam)
    if (sp && !cur.length) return
    if (!sp && w + tw > maxW && cur.length) flush()
    cur.push(t)
    w += tw
  })
  flush()
  return out.map((l) =>
    l.reduce((a, t) => {
      const p = a[a.length - 1]
      if (p && p.k === t.k && t.k !== 'code' && p.href === t.href) p.t += t.t
      else a.push({ ...t })
      return a
    }, []),
  )
}

/** One wrapped line. A right-to-left line is read from its right edge: with `w` (the width of its box) it is laid against the right edge. */
export function paraLine(line, x, c, size = 15, fam = SANS, w = 0) {
  const rtl = runsRtl(line),
    total = line.reduce((a, p) => a + runW(typeof p === 'string' ? { t: p } : p, size, fam), 0)
  if (flip(rtl) && w > total) x += w - total // against the right edge of the box (as laid out: a flipped window draws it on the left)
  runs(line, x, c, size, fam, rtl)
  let off = 1
  ;(rtl ? [...line].reverse() : line).forEach((p) => {
    const o = typeof p === 'string' ? { t: p } : p,
      lw = runW(o, size, fam)
    if (o.k === 'link')
      hit(MIR.on ? x + total - off - lw : x + off, c - 11, lw, 22, `ln${o.t}${Math.round(c)}`, () => {
        if (o.href) window.open(o.href, '_blank', 'noopener')
        else {
          const f = o.t
          if (DATA.fileText[f]) {
            st.modal = { type: 'file', name: f }
            dirty()
          } else toast(`Would open ${f}`)
        }
      })
    off += lw
  })
}

export function lastUser(id) {
  const l = msgsOf(id)
  for (let i = l.length - 1; i >= 0; i--) if (l[i].r === 'u') return l[i].t
  return ''
}

Object.assign(G, { WRC, chip, clamp, paraLine, pill, reflow, runW, toggle, wrap })
