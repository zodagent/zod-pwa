// The person's own data as the chat shows it (the views of shared/ui-spec.js): where each source comes from, and eight ways to draw it in the quiet style:
// numbers, a stripe with its colour map, a ranking, columns, a line, a calendar heat map, a table and a list. Nothing here decides what to show: the decision
// model chose the source and the view, and a view that does not suit a source (a heat map of connectors) is drawn as the nearest that does.

import { st } from './appState.js'
import { headline, hintLine, listLines } from './chatMin.js'
import { gather } from './chatUsage.js'
import { poly, rect, text } from './drawPrimitives.js'
import { CX } from './mainLayout.js'
import { MONO } from './renderCore.js'
import { V } from './shared.js'

const COLS = ['#3d7de0', '#f97316', '#14b8a6', '#f59e0b', '#a855f7', '#ec4899', '#84cc16', '#06b6d4']
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const TONE = { good: '#3fb97a', bad: '#e5534b', off: '#55534e', warn: '#e8b84a' }
const dayKey = (t) => {
  const d = new Date(t)
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate()
}
const short = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s))
const ago = (t) => {
  const m = Math.round((Date.now() - t) / 60000)
  return m < 1
    ? 'just now'
    : m < 60
      ? `${m} min ago`
      : m < 1440
        ? `${Math.round(m / 60)} h ago`
        : `${Math.round(m / 1440)} d ago`
}

/** Messages with their time: [ts] for every message written in a chat. */
function stamps() {
  const out = []
  for (const v of V.convs.filter((c) => !c.fresh && !c.panelKind))
    for (const m of st.msgs[v.id] || []) if (!m.local) out.push(m.ts || v.ts || 0)
  return out.filter(Boolean)
}

/** The rows of a source: { label, value, sub?, text?, tone?, day? }, in the order the source means. */
function rowsOf(spec) {
  const source = spec.source
  if (source === 'rows')
    return (spec.rows || []).map((r) => ({ label: r.label, value: r.value, ...(r.text ? { text: r.text } : {}) }))
  if (source === 'usage.weekday') {
    const { perWeekday } = gather()
    return [1, 2, 3, 4, 5, 6, 0].map((d) => ({ label: WEEKDAY[d], value: perWeekday[d] }))
  }
  if (source === 'usage.chats') {
    const { chats, perChat } = gather()
    return [...chats]
      .sort((a, b) => (perChat.get(b.id) || 0) - (perChat.get(a.id) || 0))
      .slice(0, 10)
      .map((v) => ({ label: v.title, value: perChat.get(v.id) || 0 }))
  }
  if (source === 'usage.daily' || source === 'usage.heat') {
    const days = source === 'usage.daily' ? 30 : 182,
      per = new Map(),
      today = new Date()
    today.setHours(0, 0, 0, 0)
    for (const t of stamps()) per.set(dayKey(t), (per.get(dayKey(t)) || 0) + 1)
    return Array.from({ length: days }, (_, i) => {
      const d = new Date(today)
      d.setDate(d.getDate() - (days - 1 - i))
      return { label: `${MONTH[d.getMonth()]} ${d.getDate()}`, value: per.get(dayKey(d)) || 0, day: d }
    })
  }
  if (source === 'usage.hours') {
    const per = Array(24).fill(0)
    for (const t of stamps()) per[new Date(t).getHours()]++
    return per.map((value, h) => ({ label: `${String(h).padStart(2, '0')}`, value }))
  }
  if (source === 'chats.recent')
    return V.convs
      .filter((c) => !c.fresh && !c.panelKind)
      .sort((a, b) => (b.ts || 0) - (a.ts || 0))
      .slice(0, 10)
      .map((v) => ({
        label: v.title,
        value: (st.msgs[v.id] || []).filter((m) => !m.local).length,
        sub: v.ts ? ago(v.ts) : '',
      }))
  if (source === 'routines.status') {
    const r = st.routines || []
    return [
      { label: 'On', value: r.filter((x) => x.on).length, tone: 'good' },
      { label: 'Off', value: r.filter((x) => !x.on).length, tone: 'off' },
      { label: 'Failing', value: r.filter((x) => x.status === 'error').length, tone: 'bad' },
    ]
  }
  if (source === 'routines.list')
    return (st.routines || []).slice(0, 12).map((r) => ({
      label: r.title,
      value: r.on ? 1 : 0,
      text: r.status === 'error' ? 'failing' : r.on ? (r.lastRunAt ? `ran ${ago(r.lastRunAt)}` : 'on') : 'off',
      tone: r.status === 'error' ? 'bad' : r.on ? 'good' : 'off',
    }))
  if (source === 'connectors.tools')
    return (CX.servers || []).map((s) => ({ label: s.name || s.id, value: (s.tools || []).length }))
  if (source === 'connectors.list')
    return (CX.servers || []).map((s) => ({
      label: s.name || s.id,
      value: (s.tools || []).length,
      text: `${s.status === 'connected' ? '' : `${s.status || 'not connected'} · `}${(s.tools || []).length} tools`,
      tone: s.status === 'connected' ? 'good' : 'off',
    }))
  if (source === 'notifications.levels') {
    const n = st.notes || []
    return [
      { label: 'Unread', value: n.filter((x) => x.unread).length, tone: 'warn' },
      { label: 'Warnings', value: n.filter((x) => x.level === 'warn').length, tone: 'warn' },
      { label: 'Failures', value: n.filter((x) => x.level === 'bad').length, tone: 'bad' },
      { label: 'Waiting for you', value: n.filter((x) => x.approval).length, tone: 'good' },
    ]
  }
  return []
}

const colorOf = (r, i) => TONE[r.tone] || COLS[i % COLS.length]

/** A view of a source: the headline, then the drawing. Returns its height. */
export function dataView(x, y, w, spec, bare = false) {
  const rows = rowsOf(spec),
    total = rows.reduce((a, r) => a + r.value, 0),
    hasDay = rows.some((r) => r.day)
  let view = spec.view
  // a view that cannot show this source is the nearest that can
  if (view === 'heat' && !hasDay) view = 'ranked'
  if ((view === 'line' || view === 'columns') && rows.length < 3) view = 'ranked'
  // a panel of a dashboard has its small heading drawn by the dashboard; a view of its own has the big one
  let yy = bare ? y : y + headline(x, y, w, `${spec.title}${total ? `: ${total}` : ''}`, total ? '#3fb97a' : '#55534e')
  if (!rows.length || (!total && !rows.some((r) => r.text)))
    return yy + hintLine(x, yy, w, [{ label: 'Nothing to show yet.', dim: true }], 'uid') - y
  if (view === 'stats') {
    const n = Math.min(4, rows.length),
      sw = Math.floor(w / n)
    rows.slice(0, 4).forEach((r, i) => {
      text(String(r.value), x + i * sw + 4, yy + 16, {
        size: 20,
        weight: 500,
        fam: MONO,
        color: r.tone ? TONE[r.tone] : '#f1efe9',
        nb: 1,
      })
      text(short(r.label, Math.floor(sw / 7)), x + i * sw + 4, yy + 38, { size: 11.5, color: '#7d7b75', nb: 1 })
    })
    return yy + 56 - y
  }
  if (view === 'bars') {
    let sx = x
    rows.forEach((r, i) => {
      const bw = i === rows.length - 1 ? x + w - sx : Math.round((r.value / (total || 1)) * w)
      if (bw > 0 && r.value) rect(sx, yy, bw, 36, colorOf(r, i))
      sx += bw
    })
    yy += 50
    let kx = x
    rows.forEach((r, i) => {
      const label = `${short(r.label, 22)}  ${r.value}${total ? ` · ${Math.round((100 * r.value) / total)}%` : ''}`,
        lw = label.length * 6.4 + 26
      if (kx + lw > x + w && kx > x) {
        kx = x
        yy += 20
      }
      rect(kx, yy + 1, 10, 10, colorOf(r, i))
      text(label, kx + 16, yy + 7, { size: 11.5, color: '#a9a7a1', nb: 1 })
      kx += lw + 8
    })
    return yy + 26 - y
  }
  if (view === 'ranked') {
    const list = [...rows].sort((a, b) => b.value - a.value).slice(0, 10),
      mx = Math.max(1, ...list.map((r) => r.value)),
      lw = Math.min(190, w * 0.36)
    list.forEach((r, i) => {
      const ry = yy + i * 26
      text(short(r.label, Math.floor(lw / 6.6)), x + 4, ry + 9, { size: 12.5, color: '#bdbbb5', nb: 1 })
      rect(x + lw, ry + 3, Math.max(2, ((w - lw - 56) * r.value) / mx), 12, colorOf(r, i))
      text(r.text || String(r.value), x + w - 4, ry + 9, {
        size: 12.5,
        weight: 600,
        color: '#e3e1db',
        align: 'r',
        nb: 1,
      })
    })
    return yy + list.length * 26 + 8 - y
  }
  if (view === 'columns' || view === 'line') {
    const H = 96,
      n = rows.length,
      mx = Math.max(1, ...rows.map((r) => r.value)),
      step = (w - 8) / n,
      base = yy + H
    rect(x, base, w, 1, '#3a3936')
    if (view === 'columns')
      rows.forEach((r, i) => {
        const h = Math.round((r.value / mx) * (H - 8))
        if (h > 0)
          rect(
            x + 4 + i * step + step * 0.15,
            base - h,
            Math.max(2, step * 0.7),
            h,
            r.value === mx ? '#e8b84a' : '#3d7de0',
          )
      })
    else {
      const pts = rows.map((r, i) => [
        x + 4 + i * (n > 1 ? (w - 8) / (n - 1) : 0),
        base - Math.round((r.value / mx) * (H - 8)),
      ])
      poly([[pts[0][0], base], ...pts, [pts.at(-1)[0], base]], '#3d7de0', 0.18) // the area under the line
      for (let i = 1; i < pts.length; i++) {
        const [x0, y0] = pts[i - 1],
          [x1, y1] = pts[i]
        poly(
          [
            [x0, y0 - 1],
            [x1, y1 - 1],
            [x1, y1 + 1],
            [x0, y0 + 1],
          ],
          '#3d7de0',
        ) // a segment, two pixels thick
      }
      const hi = rows.findIndex((r) => r.value === mx)
      rect(pts[hi][0] - 3, pts[hi][1] - 3, 6, 6, '#e8b84a')
      text(String(mx), pts[hi][0], pts[hi][1] - 12, { size: 11, weight: 700, color: '#e8b84a', align: 'c', nb: 1 })
    }
    const every = Math.max(1, Math.ceil(n / 8))
    rows.forEach((r, i) => {
      if (i % every === 0)
        text(r.label, x + 4 + i * step + step / 2, base + 14, { size: 10.5, color: '#7d7b75', align: 'c', nb: 1 })
    })
    return yy + H + 30 - y
  }
  if (view === 'heat') {
    const weeks = Math.ceil(rows.length / 7),
      cell = Math.min(14, Math.floor((w - 4) / weeks) - 2),
      mx = Math.max(1, ...rows.map((r) => r.value)),
      first = rows[0].day.getDay()
    const LEVEL = ['#2a2a28', '#1b4a31', '#2a7a4a', '#3dae69', '#7be0a0']
    rows.forEach((r, i) => {
      const k = i + first,
        col = Math.floor(k / 7),
        row = k % 7,
        lv = r.value ? Math.max(1, Math.min(4, Math.ceil((4 * r.value) / mx))) : 0
      rect(x + 4 + col * (cell + 2), yy + row * (cell + 2), cell, cell, LEVEL[lv])
    })
    return yy + 7 * (cell + 2) + 10 - y
  }
  if (view === 'list') {
    yy += listLines(
      x,
      yy,
      w,
      '',
      rows.map((r) => ({ mark: r.tone ? '●' : '·', markColor: TONE[r.tone], text: r.label })),
      'uil',
    )
    return yy - y
  }
  yy += listLines(
    x,
    yy,
    w,
    '',
    rows.map((r) => ({
      mark: '●',
      markColor: r.tone ? TONE[r.tone] : '#55534e',
      text: r.label,
      sub: r.text || String(r.value),
    })),
    'uil',
  )
  return yy - y
}

/** Several views of the person's data under one headline, each under a small heading of its own. Returns its height. */
export function dashboardView(x, y, w, spec) {
  let yy = y + headline(x, y, w, spec.title, '#3fb97a')
  for (const panel of spec.panels) {
    text(panel.title.toUpperCase(), x + 4, yy + 8, { size: 10.5, weight: 700, color: '#e8b84a', nb: 1 })
    rect(x, yy + 18, w, 1, '#33322f')
    yy += 30 + dataView(x, yy + 30, w, panel, true) + 12
  }
  return yy - y
}
