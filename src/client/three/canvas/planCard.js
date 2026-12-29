// The plan checklist of a reply, drawn quietly: a header ("Plan  2 of 5"), then a row per step, as in a task list:
//   done = a filled grey circle with a tick, dim words · being worked on = a ring with three dots, bright words · to do = a dashed ring, dim words · failed = a red circle · skipped = a plain grey one
// While the reply works and the plan has steps left, the card is pinned at the top of the chat (it stays in view as the person scrolls) and says what it is on; when the work is over it
// stays in the reply as one quiet folded line ("Plan done 5 of 5") that opens on a click.
import { foldedLine, headerOf, isActive, windowRows } from '../../../shared/plan-list.js'
import { dirty, H_, msgsOf, RUNNING, st } from './appState.js'
import { disc, mw, rect, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { MONO } from './renderCore.js'
import { G, V } from './shared.js'
import { mx } from './uiControls.js'

const ROW = 26,
  HEAD = 30,
  BG = '#262625',
  INK = { done: '#77756f', doing: '#f1efe9', todo: '#77756f', failed: '#f0a9a4', skipped: '#6a6863' }

const fit = (s, w, size) => {
  let t = String(s)
  while (t.length > 4 && mw(t, size) > w) t = `${t.slice(0, -2).trimEnd()}…`
  return t === s ? s : `${t}…`
}

/** The mark of a step at (x, y): see the top of this file. */
function mark(state, x, y) {
  if (state === 'done') {
    disc(x, y, 8, '#8c8a84')
    icon('check', x, y, 11, '#1d1c1b', 2)
  } else if (state === 'doing') {
    disc(x, y, 8.5, '#e3e1db')
    disc(x, y, 7, BG)
    for (const dx of [-3.6, 0, 3.6]) disc(x + dx, y, 1.15, '#f1efe9')
  } else if (state === 'failed') {
    disc(x, y, 8, '#e5534b', 0.9)
    icon('x', x, y, 9, '#1d1c1b', 2)
  } else if (state === 'skipped') {
    disc(x, y, 8, '#55534e')
    rect(x - 3.5, y - 0.75, 7, 1.5, '#1d1c1b')
  } else
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2
      disc(x + Math.cos(a) * 7.4, y + Math.sin(a) * 7.4, 0.95, '#77756f') // a dashed ring
    }
}

/** Where a card's fold is remembered: by chat and reply, so it stays as the person left it. */
const keyOf = (m) => `${st.sel}|${m.mid || m.ts}`
const isOpen = (m, dflt) => {
  const v = st.planOpen?.[keyOf(m)]
  return v == null ? dflt : v
}
const flip = (m, dflt) => () => {
  st.planOpen ||= {}
  st.planOpen[keyOf(m)] = !isOpen(m, dflt)
  dirty()
}

/** The height a card takes (the same whether it is drawn or only measured). */
export function cardHeight(plan, open) {
  if (!open) return HEAD
  const w = windowRows(plan.steps)
  return HEAD + w.rows.length * ROW + (w.before ? 20 : 0) + (w.after ? 20 : 0) + 8
}

/** One card at (x, y), `w` wide: its folded line, or the header and the steps. `o`: { m, open, dflt, live }. Returns its height. */
function drawCard(plan, x, y, w, o) {
  const h = cardHeight(plan, o.open),
    id = `pl${keyOf(o.m)}`
  rect(x, y, w, h, BG, { r: 12, stroke: '#333331' })
  icon(o.open ? 'chevD' : 'chevR', x + 18, y + HEAD / 2, 11, H_(id) ? '#d3d1cb' : '#8c8a84', 1.6)
  const words = o.open ? headerOf(plan) : foldedLine(plan),
    room = w - 60
  text(o.open ? words : fit(words, room, 13), x + 34, y + HEAD / 2, {
    size: o.open ? 12.5 : 13,
    weight: o.open ? 600 : 400,
    color: o.open ? '#a3a19b' : isActive(plan) ? '#d9d7d1' : '#8c8a84',
    raw: 1,
  })
  if (o.live) {
    text(G.brl('orbit'), x + w - 18, y + HEAD / 2, { size: 13, fam: MONO, color: '#e8b84a', align: 'c', nb: 1 })
    dirty() // the loader moves while it works, and only then
  }
  hit(x, y, w, HEAD, id, flip(o.m, o.dflt))
  if (!o.open) return h
  const win = windowRows(plan.steps)
  let ry = y + HEAD
  const more = (n, word) => {
    text(`${n} more ${word}`, x + 40, ry + 10, { size: 11.5, color: '#6a6863' })
    ry += 20
  }
  if (win.before) more(win.before, 'before')
  for (const s of win.rows) {
    mark(s.state, x + 22, ry + ROW / 2)
    text(fit(s.text, w - 62, 13.5), x + 40, ry + ROW / 2, {
      size: 13.5,
      weight: s.state === 'doing' ? 500 : 400,
      color: INK[s.state] || INK.todo,
      raw: 1,
    })
    ry += ROW
  }
  if (win.after) more(win.after, 'to go')
  return h
}

/** The reply being worked on, when it has a plan with steps left: the card is pinned for it. */
function pinned() {
  const list = msgsOf(st.sel),
    m = list[list.length - 1]
  return m?.r === 'a' && m.plan?.steps?.length && RUNNING.has(st.sel) && isActive(m.plan) ? m : null
}

/** The pinned card, at the top of the chat's viewport (below its title), over the messages. Open, so every step shows, until the person folds it. */
export function drawPlanSticky(top) {
  const m = pinned()
  if (!m) return
  drawCard(m.plan, mx(640) - 10, top + 6, V.TW + 20, { m, open: isOpen(m, true), dflt: true, live: true })
}

/** A reply's own plan, in its place under its name: nothing while the card is pinned (it is drawn over the chat), else one folded line that opens. Returns the y below it. */
export function planInline(m, X, c) {
  if (!m.plan?.steps?.length || m === pinned()) return c
  const open = isOpen(m, false)
  return c + drawCard(m.plan, X - 10, c - 12, V.TW + 20, { m, open, dflt: false, live: false }) + 6
}
Object.assign(G, { planInline })
