import { hintList } from '../../runtime/micro/signals.js'
import { dirty, H_, select, st } from './appState.js'
import { startChat, toast } from './chatActions.js'
import { LV } from './composerAndMarkdown.js'
import { disc, mw, rect, text, tipFlat } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { send } from './sendAndReply.js'
import { G, V } from './shared.js'
import { clamp } from './uiControls.js'

/** There is no separate Home screen: "home" is a new chat with the chat's own composer (an empty one that is already open is used again). */
export function goHome() {
  st.pageSc = 0
  st.menu = null
  const empty = V.convs.find((c) => c.fresh && !c.panelKind && !(st.msgs[c.id] || []).length)
  if (empty) select(empty.id)
  else startChat()
  dirty()
}

export function openWall() {
  G.chatPanel('wallpaper')
}

export function homeSend() {
  const t = st.input.trim()
  // a file attached with no words yet is still a message: the same rule as the chat's composer (its send button lights for files too)
  if (!t && !st.att.length) return
  if (t[0] === '/') {
    send(t)
    return
  }
  st.input = ''
  startChat()
  send(t)
}

const clockStr = () => new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

const dateStr = () => new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })

const HOME_HINTS = [
  'set me up: connect my mail and summarise it every morning',
  'what changed in my repo today?',
  'make a routine that checks my email every Friday',
  'explain this project to me',
  '/tour to see around',
]

export function typedHint() {
  // what the nervous system has to say about Zod's own state (a routine that is due, say) comes round between the stock hints, only while it is true
  const hints = hintList(G.localHints?.() || [], HOME_HINTS),
    _T0 = performance.now() % 60000,
    per = hints.map((h) => h.length * 38 + 1800 + h.length * 18 + 300)
  let tt = performance.now() % per.reduce((a, b) => a + b, 0),
    i = 0
  while (tt >= per[i]) {
    tt -= per[i]
    i++
  }
  const hs = hints[i],
    L = hs.length,
    typed = L * 38
  if (tt < typed) return hs.slice(0, Math.floor(tt / 38))
  tt -= typed
  if (tt < 1800) return hs
  tt -= 1800
  if (tt < L * 18) return hs.slice(0, L - Math.floor(tt / 18))
  return ''
}

/* ---------- message navigator: prev / next + an outline of the conversation ---------- */
function navTo(it) {
  st.scrollTo = Math.max(0, it.y + 17)
  st.stick = false
  dirty()
}

export function navStep(dir) {
  const items = st.navItems.filter((i) => i.k === 'u'),
    list = items.length ? items : st.navItems,
    v0 = st.chatSc - 29 + 14
  let t = null
  if (dir < 0) {
    for (let i = list.length - 1; i >= 0; i--)
      if (list[i].y < v0 - 8) {
        t = list[i]
        break
      }
  } else t = list.find((i) => i.y > v0 + 8)
  if (t) navTo(t)
  else toast(dir < 0 ? 'This is the first message' : 'This is the last message')
}

export function drawNavPanel(gr) {
  const items = st.navItems,
    w = Math.min(340, V.INS.w - 24),
    x = clamp(gr - w - 6, V.INS.x + 8, V.INS.x + V.INS.w - w - 8),
    y = V.INS.y + 52,
    h = Math.min(440, V.VB - V.INS.y - 40),
    rows = Math.max(3, Math.floor((h - 58) / 42))
  hit(
    0,
    0,
    V.W,
    V.H,
    'navbd',
    () => {
      st.navOpen = false
      dirty()
    },
    { cur: 'default' },
  )
  const v0 = st.chatSc - 29 + 40
  let cur = 0
  items.forEach((it, i) => {
    if (it.y <= v0) cur = i
  })
  st.navOff = clamp(st.navOff == null ? Math.max(0, cur - 2) : st.navOff, 0, Math.max(0, items.length - rows))
  rect(x, y, w, h, '#232322', { r: 16, stroke: '#3b3b39' })
  hit(x, y, w, h, 'navp', () => {}, { cur: 'default' })
  text('Messages', x + 20, y + 28, { size: 15, weight: 600, color: '#f1efe9' })
  text(String(items.length), x + 20 + mw('Messages', 15, 600) + 10, y + 29, { size: 12.5, color: '#8c8a84' })
  icon('x', x + w - 24, y + 28, 14, H_('navx') ? '#ffffff' : '#a3a19b', 1.6)
  hit(x + w - 40, y + 14, 30, 30, 'navx', () => {
    st.navOpen = false
    dirty()
  })
  rect(x + 14, y + 48, w - 28, 1, '#33332f')
  items.slice(st.navOff, st.navOff + rows).forEach((it, k) => {
    const i = st.navOff + k,
      ry = y + 56 + k * 42,
      id = `nr${i}`,
      on = i === cur
    if (on) rect(x + 8, ry, w - 16, 38, '#2d2c2a', { r: 10 })
    else if (H_(id)) rect(x + 8, ry, w - 16, 38, '#2a2a28', { r: 10 })
    const u = it.k === 'u'
    rect(x + 18, ry + 9, 3, 20, u ? '#e8b84a' : '#6a6965', { r: 1.5 })
    text(u ? 'You' : it.label || 'Zod', x + 30, ry + 12, { size: 11, weight: 700, color: u ? '#e8b84a' : '#a3a19b' })
    let t = it.t || '…'
    while (mw(t, 13) > w - 90 && t.length > 4) t = t.slice(0, -2)
    if (t !== (it.t || '…')) t += '…'
    text(t, x + 30, ry + 28, { size: 13, color: on ? '#ffffff' : '#d3d1cb' })
    text(String(i + 1), x + w - 24, ry + 19, { size: 11.5, color: '#6f6d68', align: 'r' })
    hit(x + 8, ry, w - 16, 38, id, () => {
      st.navOpen = false
      navTo(it)
    })
  })
  if (items.length > rows) {
    const th = Math.max(24, ((h - 64) * rows) / items.length),
      ty = y + 54 + (st.navOff / (items.length - rows)) * (h - 64 - th)
    rect(x + w - 8, ty, 3, th, '#4a4a47', { r: 1.5 })
  }
}

/* (the old ruler, no longer used) */
export function drawRuler(CT) {
  const items = st.navItems,
    n = items.length,
    availMax = V.VB - CT - 64,
    // a fixed-size ruler: it shows a window of at most 22 ticks and never grows with the chat; the window follows the message you are on
    // and scrolls with the wheel or by pointing at its top or bottom end
    gap = Math.max(10, Math.min(15, availMax / Math.min(n, 22))),
    vis = Math.max(1, Math.min(n, 22, Math.floor(availMax / gap))),
    avail = gap * vis,
    top = CT + (V.VB - CT - avail) / 2,
    off = clamp(st.rlOff || 0, 0, Math.max(0, n - vis))
  const right = V.INS.x + V.INS.w - 14,
    hv = H_('nav') || (st.drag && st.drag.k === 'navbar'),
    my = st.mouse[1],
    yOf = (i) => top + (i - off + 0.5) * gap
  st.rlGeom = { top, gap, vis, off, avail }
  const A = st.rlA || [],
    hov = st.rlHov || 0
  const v0 = st.chatSc - 29,
    v1 = v0 + (V.VB - CT)
  let cur = 0
  items.forEach((it, i) => {
    if (it.y <= v0 + 40) cur = i
  })
  st.rlCur = cur
  let near = -1
  if (hv) {
    let bd = 1e9
    for (let i = Math.max(0, Math.floor(off)); i < Math.min(n, Math.ceil(off + vis)); i++) {
      const d = Math.abs(yOf(i) - my)
      if (d < bd) {
        bd = d
        near = i
      }
    }
  }
  st.rlRect = [right - 92, top - 30, 114, avail + 60]
  {
    const cwR = 32 + 12 * hov,
      chR = avail + 28
    st.notches[3] = [V.INS.x + V.INS.w - cwR, top - 14, cwR + 40, chR]
  }
  items.forEach((it, i) => {
    if (i < off - 1 || i > off + vis + 1) return
    const y = yOf(i),
      u = it.k === 'u',
      inView = it.y >= v0 - 20 && it.y <= v1,
      isCur = i === cur
    const k = A[i] || 0,
      base = u ? 14 : it.k === 'b' ? 6 : 9,
      edge = clamp(Math.min(y - top, top + avail - y) / (gap * 2.2), 0, 1),
      len = (base + (isCur ? 4 : inView ? 2 : 0) + 10 * k) * (0.35 + 0.65 * edge)
    const col = i === near ? '#ffffff' : isCur ? '#e8b84a' : it.lv ? LV[it.lv] : inView ? '#d3d1cb' : '#78756f'
    rect(right - len, y - 1.2 - k * 0.6, len, 2.4 + k * 1.2, col, {
      r: 1.5,
      opacity: (i === near || isCur ? 1 : inView ? 0.9 : 0.7) * edge,
    })
    if (isCur && !hv && edge > 0.5) disc(right + 7, y, 2.4, '#e8b84a')
  })
  if (near >= 0 && hov > 0.5) {
    const it = items[near],
      u = it.k === 'u',
      lab = u ? 'You' : it.label || 'Zod',
      body = it.t || '…',
      cnt = `${near + 1} / ${n}`
    let t = body
    const maxW = Math.min(300, V.INS.w * 0.5)
    while (mw(t, 12.5) > maxW && t.length > 4) t = t.slice(0, -2)
    if (t !== body) t += '…'
    const tw = Math.max(mw(t, 12.5), mw(lab, 11.5, 700) + 14 + mw(cnt, 11.5)) + 30,
      th = 50,
      ty = clamp(yOf(near) - th / 2, top - 8, top + avail - th + 8),
      tx = V.INS.x + V.INS.w - (32 + 12 * hov) + 2 - tw
    tipFlat([tx, ty, tw, th], clamp(hov, 0, 1), '#1d1c1b', 'r', [top - 14, top + avail + 14])
    text(lab, tx + 16, ty + 16, { size: 11.5, weight: 700, color: u ? '#e8b84a' : '#a3a19b' })
    text(cnt, tx + 16 + mw(lab, 11.5, 700) + 10, ty + 16, { size: 11.5, color: '#6f6d68' })
    text(t, tx + 16, ty + 34, { size: 12.5, color: '#f1efe9' })
  }
  hit(right - 70, top - 12, 86, avail + 24, 'nav', () => {}, { drag: 'navbar', cbar: { top, gap, n }, cur: 'pointer' })
}

Object.assign(G, { clockStr, dateStr, goHome, homeSend, openWall, typedHint })
