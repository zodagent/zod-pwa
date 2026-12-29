// Usage in the chat, explorable: the numbers, then a map of the days you can press (a day opens what we did that day), with a choice of how far
// back it goes, a bar for each day of the week, and the chats that took most of the time.

import { dirty, H_, select, st } from './appState.js'
import { plain, take } from './chatAsk.js'
import { hintLine, listLines } from './chatMin.js'
import { note } from './chatSay.js'
import { mw, rect, text } from './drawPrimitives.js'
import { hit } from './hitRegions.js'
import { MONO } from './renderCore.js'
import { G, V } from './shared.js'

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const LEVEL = ['#2a2a28', '#1b4a31', '#2a7a4a', '#3dae69', '#7be0a0']
/** @type {[string, number][]} */
const RANGES = [
  ['3 months', 13],
  ['6 months', 26],
  ['A year', 52],
]
const DAYCOL = ['#a855f7', '#3d7de0', '#14b8a6', '#84cc16', '#f59e0b', '#f97316', '#ec4899'] // Sun..Sat
const STEP = 15

const dayKey = (t) => {
  const d = new Date(t)
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate()
}
const keyDate = (k) => new Date(Math.floor(k / 10000), Math.floor((k % 10000) / 100) - 1, k % 100)
const longDay = (k) => keyDate(k).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })

/** Every message, counted on the day it was written (a message without a time counts on the day its chat began). */
export function gather() {
  const chats = V.convs.filter((v) => !v.fresh && !v.panelKind),
    perDay = new Map(),
    perWeekday = Array(7).fill(0),
    perChat = new Map()
  let all = 0,
    sent = 0
  for (const v of chats)
    for (const m of st.msgs[v.id] || []) {
      if (m.local) continue
      const ts = m.ts || v.ts
      all++
      if (m.r === 'u') sent++
      perChat.set(v.id, (perChat.get(v.id) || 0) + 1)
      if (!ts) continue
      const k = dayKey(ts),
        d = perDay.get(k) || { n: 0, chats: new Map() }
      d.n++
      d.chats.set(v.id, (d.chats.get(v.id) || 0) + 1)
      perDay.set(k, d)
      perWeekday[new Date(ts).getDay()]++
    }
  return { chats, perDay, perWeekday, perChat, all, sent }
}

function usage(_b, X, c, width) {
  return plain(X, c, width, (x, y, w) => {
    const { chats, perDay, perWeekday, perChat, all, sent } = gather(),
      weeksWanted = st.usageWeeks || 52, // a whole year by default
      busiest = [...perDay.entries()].sort((a, b) => b[1].n - a[1].n)[0],
      sel = st.usageDay && perDay.has(st.usageDay) ? st.usageDay : st.usageDay || null
    // the run of days in a row, ending today or yesterday
    let streak = 0
    for (let t = Date.now(); ; t -= 864e5) {
      if (perDay.has(dayKey(t))) streak++
      else if (streak > 0 || t < Date.now() - 864e5) break
      if (streak > 400) break
    }
    text(`${all} messages over ${perDay.size} days`, x + 4, y + 18, {
      size: 22,
      weight: 500,
      fam: MONO,
      color: '#f1efe9',
      nb: 1,
    })
    rect(x, y + 36, w, 2, streak > 1 ? '#e8b84a' : '#3dae69', { opacity: 0.9 })
    let yy = y + 52
    yy += hintLine(
      x,
      yy,
      w,
      [
        { label: `${chats.length} chats` },
        { label: `${sent} written by you, ${all - sent} by me` },
        { label: `${streak} ${streak === 1 ? 'day' : 'days'} in a row`, color: streak > 1 ? '#e8b84a' : undefined },
      ].map((it) => ({ ...it, dim: true })),
      'usi',
    )
    yy += hintLine(
      x,
      yy,
      w,
      RANGES.map(([label, n]) => ({
        label: `Last ${label.toLowerCase()}`,
        on: weeksWanted === n,
        fn: () => {
          st.usageWeeks = n
          note('info', `Showing the last ${label.toLowerCase()}.`)
        },
      })),
      'usr',
    )
    if (busiest)
      yy += hintLine(
        x,
        yy,
        w,
        [
          {
            label: `Busiest: ${longDay(busiest[0])}, ${busiest[1].n} messages. Press a day to see what we did.`,
            dim: true,
          },
        ],
        'usb',
      )
    yy += 6
    if (!take()) return yy - y
    // the map
    // the squares shrink (down to 6 px a week) so the whole range fits the width; only below that are fewer weeks shown
    const labelW = 30,
      avail = w - 8 - labelW,
      step = Math.min(STEP, Math.max(6, Math.floor(avail / weeksWanted))),
      cell = Math.max(3, step - 3),
      weeks = Math.max(8, Math.min(weeksWanted, Math.floor(avail / step))),
      mapH = 22 + 7 * step + 24,
      today = new Date()
    today.setHours(0, 0, 0, 0)
    const start = new Date(today)
    start.setDate(start.getDate() - ((today.getDay() + 6) % 7) - (weeks - 1) * 7)
    const mx = Math.max(1, ...[...perDay.values()].map((d) => d.n))
    const gx = x + 4 + labelW,
      gy = yy + 24
    ;['Mon', '', 'Wed', '', 'Fri', '', ''].forEach((d, r) => {
      if (d) text(d, x + 4, gy + r * step + cell / 2, { size: 10.5, color: '#7d7b75', nb: 1 })
    })
    let tip = null,
      lastMonth = -1,
      lastLabel = -9
    for (let col = 0; col < weeks; col++) {
      const first = new Date(start)
      first.setDate(first.getDate() + col * 7)
      if (first.getMonth() !== lastMonth) {
        lastMonth = first.getMonth()
        if (col - lastLabel >= 3)
          text(MONTH[lastMonth], gx + col * step, yy + 14, { size: 10.5, color: '#7d7b75', nb: 1 })
        lastLabel = col
      }
      for (let r = 0; r < 7; r++) {
        const d = new Date(start)
        d.setDate(d.getDate() + col * 7 + r)
        if (d > today) continue
        const k = dayKey(d),
          n = perDay.get(k)?.n || 0,
          cx = gx + col * step,
          cy = gy + r * step,
          id = `usd${k}`,
          lv = n ? Math.max(1, Math.min(4, Math.ceil((4 * n) / mx))) : 0
        rect(cx, cy, cell, cell, LEVEL[lv], { stroke: sel === k ? '#e8b84a' : undefined, sw: 1.5 })
        hit(cx - 1, cy - 1, step, step, id, () => {
          st.usageDay = sel === k ? null : k
          dirty()
        })
        if (H_(id))
          tip = {
            cx,
            cy,
            label: `${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}: ${n ? `${n} message${n === 1 ? '' : 's'}` : 'nothing'}`,
          }
      }
    }
    // the legend
    const ly = yy + mapH - 16
    text('Less', x + w - 140, ly, { size: 10.5, color: '#7d7b75', align: 'r', nb: 1 })
    LEVEL.forEach((col, i) => {
      rect(x + w - 134 + i * 16, ly - 6, 12, 12, col)
    })
    text('More', x + w - 50, ly, { size: 10.5, color: '#7d7b75', nb: 1 })
    if (tip) {
      const tw = mw(tip.label, 12, 500) + 20,
        tx = Math.min(x + w - tw - 6, Math.max(x + 6, tip.cx - tw / 2))
      rect(tx, tip.cy - 32, tw, 26, '#111110', { r: 8, stroke: '#4a4a46' })
      text(tip.label, tx + 10, tip.cy - 19, { size: 12, weight: 500, color: '#f1efe9', nb: 1 })
    }
    yy += mapH + 12
    // the day that was pressed: what we did that day
    if (!take()) return yy - y
    const day = sel ? perDay.get(sel) : null
    if (sel) {
      yy += listLines(
        x,
        yy,
        w,
        `${longDay(sel).toUpperCase()} · ${day ? `${day.n} MESSAGES IN ${day.chats.size} CHAT${day.chats.size === 1 ? '' : 'S'}` : 'NOTHING THAT DAY'}`,
        day
          ? [...day.chats.entries()].slice(0, 6).map(([id, n]) => {
              const v = chats.find((z) => z.id === id)
              return {
                text: v?.title || 'Chat',
                sub: `${n} message${n === 1 ? '' : 's'}`,
                action: { label: 'Open', fn: () => v && select(v.id) },
              }
            })
          : [{ text: 'We did not talk on this day.', dim: true }],
        'usdc',
      )
      yy += hintLine(
        x,
        yy,
        w,
        [
          {
            label: 'Close the day',
            fn: () => {
              st.usageDay = null
              dirty()
            },
          },
        ],
        'usdx',
      )
    }
    // which days of the week
    if (!take()) return yy - y
    text('BY DAY OF THE WEEK', x + 4, yy + 8, { size: 10.5, weight: 700, color: '#7d7b75', nb: 1 })
    yy += 24
    // one stripe, a colour for each day as wide as its messages; the colour map under it says which is which
    const wtotal = perWeekday.reduce((a, n) => a + n, 0) || 1,
      order = [1, 2, 3, 4, 5, 6, 0]
    if (!perWeekday.some((n) => n)) rect(x, yy, w, 40, '#2a2a28')
    let sx = x
    order.forEach((d, i) => {
      const n = perWeekday[d],
        bw = i === order.length - 1 ? x + w - sx : Math.round((n / wtotal) * w)
      if (bw > 0 && n) {
        rect(sx, yy, bw, 40, DAYCOL[d])
        hit(sx, yy, bw, 40, `usw${d}`, () =>
          note('info', `${WEEKDAY[d]}: ${n} messages, ${Math.round((100 * n) / wtotal)}% of all.`),
        )
      }
      sx += bw
    })
    yy += 54
    let kx = x
    order.forEach((d) => {
      const n = perWeekday[d],
        label = `${WEEKDAY[d]}  ${n} · ${Math.round((100 * n) / wtotal)}%`,
        lw = mw(label, 11.5, 500) + 22
      if (kx + lw > x + w && kx > x) {
        kx = x
        yy += 20
      }
      rect(kx, yy + 1, 10, 10, DAYCOL[d])
      text(label, kx + 16, yy + 7, {
        size: 11.5,
        weight: d === new Date().getDay() ? 700 : 500,
        color: d === new Date().getDay() ? '#f1efe9' : '#a9a7a1',
        nb: 1,
      })
      kx += lw + 8
    })
    yy += 34
    const top = [...chats].sort((a, b) => (perChat.get(b.id) || 0) - (perChat.get(a.id) || 0)).slice(0, 5)
    if (top.length)
      yy += listLines(
        x,
        yy,
        w,
        'MOST ACTIVE CHATS',
        top.map((v) => ({
          text: v.title,
          sub: `${perChat.get(v.id) || 0} messages`,
          action: { label: 'Open', fn: () => select(v.id) },
        })),
        'usl',
      )
    return yy - y
  })
}

Object.assign(G.viewBlocks, { 'zod-usage': usage })
G.usageGather = gather // chatUiNotes.js tells the model these numbers
