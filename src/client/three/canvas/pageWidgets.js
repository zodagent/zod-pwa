import { dirty, H_, st } from './appState.js'
import { caretSlot, editText, shapeshifter } from './caret.js'
import { LIVE, setTab, startChat, toast } from './chatActions.js'
import { codeLine } from './composerAndMarkdown.js'
import { relaysOn } from './daemonNeeded.js'
import { ZD } from './demoData.js'
import { disc, mw, rect, slidePill, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { logoOf } from './logos.js'
import { relayTab } from './relayWords.js'
import { anim, DS, glowRing, MONO, mixHex } from './renderCore.js'
import { send } from './sendAndReply.js'
import { G, V } from './shared.js'

export function tile(x, y, s, label, col, ic, logo) {
  /* a tinted disc in the item's own colour: its real logo when it has one, else an icon, else its initial */
  const c = col || '#8c8a84',
    lg = logo ? logoOf(logo) : null
  if (lg?.state === 'ok') {
    disc(x + s / 2, y + s / 2, s / 2, c, 0.2)
    G.imgPlane(lg, x + s * 0.27, y + s * 0.27, s * 0.46, s * 0.46, 0)
    return
  }
  disc(x + s / 2, y + s / 2, s / 2, c, 0.2)
  if (ic) {
    icon(ic, x + s / 2, y + s / 2, Math.round(s * 0.5), c, 1.5)
    return
  }
  text(String(label)[0].toUpperCase(), x + s / 2, y + s / 2, {
    size: Math.round(s * 0.44),
    weight: 700,
    color: c,
    align: 'c',
  })
}

V.PTRM = 1e5
V.PTL = 0
V.PTW = 0
V.PTBG = '#1f1f1e'

st.hsc = st.hsc || {}

st.hsMax = {}

st.hsAct = {}

export function pTabs(x, y, tabs, cur, id, fn) {
  const w = V.PTW || V.W - 2 * x,
    ws = tabs.map((t) => mw(t, 13.5, 500) + 22),
    tot = ws.reduce((a, b) => a + b + 4, 0)
  if (tot <= w + 4) {
    let xx = x
    tabs.forEach((t) => {
      xx += G.chip(xx, y, t, cur === t, id + t, () => fn(t)) + 8
    })
    return y + 34
  }
  const max = tot - w
  st.hsMax[id] = max
  const ix = tabs.indexOf(cur)
  if (st.hsAct[id] !== cur) {
    st.hsAct[id] = cur
    let ax = 0
    for (let i = 0; i < ix; i++) ax += ws[i] + 4
    st.hsc[id] = G.clamp(ax - w / 2 + (ws[Math.max(0, ix)] || 0) / 2, 0, max)
  }
  const off = G.clamp(st.hsc[id] || 0, 0, max)
  st.hsc[id] = off
  let xx = x - off
  tabs.forEach((t, i) => {
    const tw = ws[i],
      on = t === cur
    if (xx + tw > x - 2 && xx < x + w + 2) {
      text(t, xx + 11, y, {
        size: 13.5,
        weight: on ? 600 : 500,
        color: on ? '#f4f2ec' : H_(id + t) ? '#e3e1db' : '#8f8d87',
      })
      if (on) slidePill(`tab:${id}`, xx + 4, y + 13, tw - 8, 2, 1, DS.accent)
      const h0 = Math.max(xx, x),
        h1 = Math.min(xx + tw, x + w)
      if (h1 > h0 + 2) hit(h0, y - 14, h1 - h0, 28, id + t, () => fn(t), { hs: id })
    }
    xx += tw + 4
  })
  rect(V.PTL, y - 17, x - V.PTL, 36, V.PTBG)
  rect(x + w, y - 17, Math.min(V.PTRM, Math.max(0, V.W - x - w + 40)), 36, V.PTBG)
  if (off > 2) icon('chevL', x - 8, y, 11, '#6f6d68', 1.6)
  if (off < max - 2) icon('chevR', x + w + 8, y, 11, '#6f6d68', 1.6)
  return y + 40
}

export function segCtl(rx, y, opts, val, id, fn) {
  const ws = opts.map((o) => mw(o[1], 12.5, 500) + 22),
    tot = ws.reduce((a, b) => a + b, 0)
  let sx = rx - tot
  rect(sx, y - 14, tot, 28, '#1f1f1e', { r: DS.rIn, stroke: DS.line })
  opts.forEach(([v, lab], i) => {
    const on = val === v
    if (on) slidePill(`seg${id}`, sx + 1, y - 13, ws[i] - 2, 26, 8, '#3a3a38')
    else if (H_(id + i)) rect(sx + 1, y - 13, ws[i] - 2, 26, '#2a2a28', { r: 8 })
    text(lab, sx + ws[i] / 2, y, { size: 12.5, weight: 500, color: on ? '#f1efe9' : '#a3a19b', align: 'c' })
    hit(sx, y - 14, ws[i], 28, id + i, () => fn(v))
    sx += ws[i]
  })
  return tot
}

export function badge(x, y, label, col, right) {
  const w = mw(label, 10.5, 700) + 16,
    bx = right ? x - w : x
  rect(bx, y - 9, w, 18, col, { r: 6, opacity: 0.16 })
  text(label, bx + w / 2, y, { size: 10.5, weight: 700, color: col, align: 'c' })
  return w
}

export function listRow(x, y, w, o) {
  const h = o.h || 58,
    hv = H_(o.id) && o.fn
  if (hv) rect(x - 8, y, w + 16, h, '#ffffff', { r: DS.rRow, opacity: 0.045 })
  let tx = x + 4
  if (o.tile) {
    tile(x + 4, y + (h - 32) / 2, 32, o.tile[0], o.tile[1], o.tile[2])
    tx = x + 50
  }
  const rw = o.right ? o.right(x + w - 4, y + h / 2) : 0
  let t = o.title
  while (mw(t, 14, 500) > w - (tx - x) - rw - 24 && t.length > 4) t = t.slice(0, -2)
  if (t !== o.title) t += '…'
  text(t, tx, y + (o.sub ? h / 2 - 8 : h / 2), { size: 14, weight: 500, color: '#efede7' })
  if (o.sub) {
    let sb = o.sub
    while (mw(sb, 12.5) > w - (tx - x) - rw - 24 && sb.length > 4) sb = sb.slice(0, -2)
    if (sb !== o.sub) sb += '…'
    text(sb, tx, y + h / 2 + 10, { size: 12.5, color: '#7d7b75' })
  }
  rect(x, y + h - 1, w, 1, '#ffffff', { opacity: 0.055 })
  if (o.fn) hit(x - 8, y, w + 16 - (o.noRight ? 0 : rw + 12), h, o.id, o.fn)
  return h
}

export const fmtDay = (ts) => new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' })

export const ago = (ts) => {
  const m = Math.round((Date.now() - ts) / 60000)
  return m < 1
    ? 'just now'
    : m < 60
      ? `${m}m ago`
      : m < 1440
        ? `${Math.round(m / 60)}h ago`
        : `${Math.round(m / 1440)}d ago`
}

export function inputBox(x, y, w, obj, key, ph, secret, id, err) {
  const foc = st.kb === 'field' && st.field && st.field.obj === obj && st.field.key === key,
    v = String(obj[key] || '')
  const fk = anim(`ib${id || key + Math.round(y)}`, foc ? 1 : 0, 14)
  glowRing(x, y, w, DS.hIn, DS.rIn, fk, 0.5)
  rect(x, y, w, DS.hIn, '#1b1b1a', { r: DS.rIn, stroke: err ? DS.danger : mixHex('#3a3a38', DS.accent, fk) })
  if (v) editText(v, x + 12, y + 19, { size: 13, color: '#efede7', active: foc, maxW: w - 24, secret })
  else {
    text(ph || '', x + 12 + caretSlot(foc), y + 19, { size: 13, color: '#6f6d68' })
    if (foc) shapeshifter(x + 12, y + 19, 18, '', 13)
  }
  hit(
    x,
    y,
    w,
    38,
    id || `in${key}${Math.round(y)}`,
    () => {
      st.field = { obj, key }
    },
    { kb: 'field', cur: 'text' },
  )
  return 46
}

export function goPage(v, tab) {
  if (v === 'Notifications') {
    st.menu = null
    st.modal = null
    setTab(1)
    dirty()
    return
  }
  if (v === 'Settings') {
    G.openSettings()
    return
  }
  if (v === 'Search') {
    G.openSearch()
    return
  }
  if (relayTab(v)) {
    G.chatPanel(v.toLowerCase(), tab)
    return
  }
  st.pageSc = 0
  st.menu = null
  st.view = v
  st.modal = null
  if (!st.sbDock) st.sidebar = false
  dirty()
}

/** The pages of the menus: one Relays entry when the daemon has relays, else Routines and Connectors. */
export const pageList = () => (relaysOn() ? RELAY_PAGE : PAGE_LIST)
const RELAY_PAGE = [['Relays', 'relay', 'What Zod does on its own, and the apps it can use']]
const PAGE_LIST = [
  ['Connectors', 'plug', 'MCP servers and the tools the agent can use'],
  ['Routines', 'clock', 'What Zod does on its own, on a timetable'],
]

/* ---------- Connectors ---------- */
export const cnAll = () => (LIVE && G.CX.cat.length ? G.CX.cat : ZD.connectors.concat(st.custom))

export const cnTools = (c) =>
  [`${c.id}_read`, `${c.id}_search`, `${c.id}_write`, `${c.id}_delete`].slice(0, c.app ? 4 : 3)

export const POL = [
  ['allow', 'Allow'],
  ['ask', 'Ask me'],
  ['deny', 'Block'],
]

function cnAsk(c) {
  const e = c.entry || {},
    how = e.url ? `address ${e.url}` : [e.command, ...String(e.args || '').split(/\s+/)].filter(Boolean).join(' '),
    needs = [...(e.env || []).map((v) => v.name), ...(e.headers || []).map((h) => h.name)]
  const t =
    'Install the connector "' +
    c.name +
    '"' +
    (how ? ` (${how})` : '') +
    '. Connect it with connector_add_server' +
    (needs.length ? `, ask me for what it needs (${needs.join(', ')})` : '') +
    ', then tell me what it can do for me.'
  startChat()
  setTimeout(() => send(t), 0)
}

export function cnInstall(c) {
  if (LIVE) {
    cnAsk(c)
    return
  }
  st.inst[c.id] = true
  V.persist()
  toast(`${c.name} added. Zod will ask before it runs a tool.`)
  dirty()
}

export function srcBox(x, y, w, code, _id) {
  const mc = Math.max(10, Math.floor((w - 70) / mw('M', 12.5, 400, MONO))),
    rows = []
  code.split('\n').forEach((l, i) => {
    if (!l.length) {
      rows.push([i + 1, ''])
      return
    }
    for (let k = 0; k < l.length; k += mc) rows.push([k ? '' : i + 1, l.slice(k, k + mc)])
  })
  const ch = rows.length * 19 + 26
  rect(x, y, w, ch, '#171716', { r: 12, stroke: '#2a2a28' })
  rect(x, y + 1, 44, ch - 2, '#1c1c1b', { r: 11 })
  rows.forEach(([n, l], i) => {
    if (n) text(String(n), x + 32, y + 21 + i * 19, { size: 11.5, fam: MONO, color: '#5d5b56', align: 'r' })
    codeLine(l, x + 56, y + 21 + i * 19)
  })
  return ch
}

export function ghHeader(x, w, y, title, sub, _right) {
  text(title, x, y + 8, { size: 10.5, weight: 700, color: '#8c8a84' })
  if (sub) text(sub, x + w, y + 8, { size: 11.5, color: '#6f6d68', align: 'r' })
  return y + 24
}

Object.assign(G, { pageList, goPage, tile })
