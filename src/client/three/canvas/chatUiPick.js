// The pickers of a form, drawn in the chat in the quiet style: a month calendar for a date and a grid of hours and minutes for a time. Plain words that
// turn gold when chosen, no boxes: you press a day, or an hour and a minute, and the field takes it.

import { dirty, H_ } from './appState.js'
import { hintLine } from './chatMin.js'
import { rect, text } from './drawPrimitives.js'
import { hit } from './hitRegions.js'

const MONTHS = new Map() // picker id -> { y, m }: the month being looked at
const NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]
const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
const iso = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** One pressable word at (x, y) (its middle), underlined when pointed at; `on` makes it gold. Returns its width. */
function word(label, x, y, id, on, fn, o = {}) {
  const hv = H_(id)
  const col = on ? '#e8b84a' : hv ? '#ffffff' : o.dim ? '#55534e' : '#a9a7a1'
  text(label, x, y, { size: o.size || 12.5, weight: on ? 700 : 500, color: col, align: o.align || 'l', nb: 1 })
  if (hv && !on) rect(o.align === 'c' ? x - 6 : x, y + 9, 12, 1, '#ffffff', { opacity: 0.6 })
  hit((o.align === 'c' ? x - 14 : x - 4) | 0, y - 11, 28, 22, id, fn)
}

/** A month to press a day in. `value` is an ISO date or undefined; `set(iso)` takes the day. Returns its height. */
export function calendar(x, y, w, value, id, set) {
  const now = new Date(),
    chosen = value ? new Date(`${value}T00:00:00`) : null,
    seen = MONTHS.get(id) || { y: (chosen || now).getFullYear(), m: (chosen || now).getMonth() }
  const go = (d) => {
    const t = new Date(seen.y, seen.m + d, 1)
    MONTHS.set(id, { y: t.getFullYear(), m: t.getMonth() })
    dirty()
  }
  const cw = Math.min(40, Math.floor((w - 8) / 7)),
    gx = x + 4
  // the month, with a word to each side to move it
  word('‹', gx, y + 10, `${id}p`, false, () => go(-1), { size: 16 })
  text(`${NAMES[seen.m]} ${seen.y}`, gx + 3.5 * cw, y + 10, {
    size: 13,
    weight: 600,
    color: '#e3e1db',
    align: 'c',
    nb: 1,
  })
  word('›', gx + 7 * cw - 12, y + 10, `${id}n`, false, () => go(1), { size: 16 })
  for (const [i, d] of DAYS.entries())
    text(d, gx + i * cw + cw / 2, y + 36, { size: 10.5, weight: 700, color: '#6f6d68', align: 'c', nb: 1 })
  const first = (new Date(seen.y, seen.m, 1).getDay() + 6) % 7,
    count = new Date(seen.y, seen.m + 1, 0).getDate()
  for (let d = 1; d <= count; d++) {
    const k = first + d - 1,
      cx = gx + (k % 7) * cw + cw / 2,
      cy = y + 58 + Math.floor(k / 7) * 26,
      date = new Date(seen.y, seen.m, d),
      on = chosen && iso(date) === iso(chosen),
      today = iso(date) === iso(now),
      did = `${id}d${d}`,
      hv = H_(did)
    text(String(d), cx, cy, {
      size: 12.5,
      weight: on ? 700 : 500,
      color: on ? '#e8b84a' : hv ? '#ffffff' : '#c3c1bb',
      align: 'c',
      nb: 1,
    })
    if (today) rect(cx - 6, cy + 9, 12, 2, on ? '#e8b84a' : '#77756f')
    if (on) rect(cx - 12, cy - 2, 2, 4, '#e8b84a')
    hit(cx - cw / 2, cy - 12, cw, 24, did, () => {
      set(iso(date))
      dirty()
    })
  }
  const rows = Math.ceil((first + count) / 7),
    top = y + 58 + rows * 26 - 6
  const plus = (n) => {
    const t = new Date()
    t.setDate(t.getDate() + n)
    return () => {
      set(iso(t))
      MONTHS.set(id, { y: t.getFullYear(), m: t.getMonth() })
      dirty()
    }
  }
  hintLine(
    x,
    top,
    w,
    [
      { label: 'Today', fn: plus(0) },
      { label: 'Tomorrow', fn: plus(1) },
      { label: 'In a week', fn: plus(7) },
    ],
    `${id}q`,
  )
  return top + 24 - y
}

/** Hours and minutes to press. `value` is "HH:MM" (or "H:MM am"); `set("HH:MM")` takes it. Returns its height. */
export function timeGrid(x, y, w, value, id, set) {
  const m = /^(\d{1,2}):(\d{2})\s*(am|pm)?$/i.exec(String(value || '').trim())
  let h = m ? Number(m[1]) : null
  if (m?.[3]?.toLowerCase() === 'pm' && h < 12) h += 12
  if (m?.[3]?.toLowerCase() === 'am' && h === 12) h = 0
  const min = m ? Number(m[2]) : null,
    cw = Math.floor((w - 8) / 12),
    gx = x + 4,
    two = (n) => String(n).padStart(2, '0'),
    put = (hh, mm) => {
      set(`${two(hh)}:${two(mm)}`)
      dirty()
    }
  text('HOUR', gx, y + 8, { size: 10.5, weight: 700, color: '#6f6d68', nb: 1 })
  for (let i = 0; i < 24; i++)
    word(
      two(i),
      gx + (i % 12) * cw + cw / 2,
      y + 30 + Math.floor(i / 12) * 24,
      `${id}h${i}`,
      h === i,
      () => put(i, min ?? 0),
      { align: 'c', size: 12 },
    )
  text('MINUTE', gx, y + 84, { size: 10.5, weight: 700, color: '#6f6d68', nb: 1 })
  for (let i = 0; i < 12; i++)
    word(two(i * 5), gx + i * cw + cw / 2, y + 106, `${id}m${i}`, min === i * 5, () => put(h ?? 9, i * 5), {
      align: 'c',
      size: 12,
    })
  return 124
}
