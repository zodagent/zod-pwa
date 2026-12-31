// The plan checklist of a reply, drawn as an ordinary part of the message: a quiet header ("Plan  2 of 5"), then a line per step, on the chat's own background and in its flow (it scrolls
// with the messages, nothing is pinned over them):
//   done = a small tick, dim words struck through · being worked on = a small dot in a ring, bright words · to do = a small ring · failed = a small red cross · skipped = a dash, struck through
// It stays open when the work is over, so what was done can be read; a click on the header folds it to one line ("Plan done 5 of 5").
import { foldedLine, headerOf } from '../../../shared/plan-list.js'
import { dirty, H_, st } from './appState.js'
import { disc, mw, rect, text } from './drawPrimitives.js'
import { hit, I, icon } from './hitRegions.js'
import { G, V } from './shared.js'

const ROW = 23,
  HEAD = 24,
  INK = { done: '#77756f', doing: '#f1efe9', todo: '#a3a19b', failed: '#f0a9a4', skipped: '#6a6863' },
  STRUCK = new Set(['done', 'skipped'])

const fit = (s, w, size) => {
  let t = String(s)
  while (t.length > 4 && mw(t, size) > w) t = `${t.slice(0, -2).trimEnd()}…`
  return t === s ? s : `${t}…`
}

/** The small mark of a step at (x, y): see the top of this file. */
function mark(state, x, y) {
  if (state === 'done') icon('check', x, y, 10, '#8c8a84', 1.6)
  else if (state === 'failed') icon('x', x, y, 9, '#e5534b', 1.6)
  else if (state === 'skipped') rect(x - 3.5, y - 0.6, 7, 1.2, '#6a6863')
  else {
    const on = state === 'doing'
    icon('ring', x, y, 12, on ? '#e3e1db' : '#6a6863', 1.6)
    if (on) disc(x, y, 1.8, '#f1efe9')
  }
}

/** Where a plan's fold is remembered: by chat and reply, so it stays as the person left it. */
const keyOf = (m) => `${st.sel}|${m.mid || m.ts}`
const isOpen = (m) => st.planOpen?.[keyOf(m)] ?? true

/** A reply's own plan, in its place under its name. Returns the y below it. */
export function planInline(m, X, c) {
  const plan = m.plan
  if (!plan?.steps?.length) return c
  const open = isOpen(m),
    id = `pl${keyOf(m)}`,
    top = c - 12,
    ink = H_(id) ? '#d3d1cb' : '#8c8a84'
  icon(open ? 'chevD' : 'chevR', X + 6, top + HEAD / 2, 11, ink, 1.6)
  text(open ? headerOf(plan) : fit(foldedLine(plan), V.TW - 30, 13), X + 20, top + HEAD / 2, {
    size: 13,
    color: ink,
    raw: 1,
  })
  hit(X, top, V.TW, HEAD, id, () => {
    st.planOpen ||= {}
    st.planOpen[keyOf(m)] = !open
    dirty()
  })
  let y = top + HEAD
  for (const s of open ? plan.steps : []) {
    const words = fit(s.text, V.TW - 24, 14),
      color = INK[s.state] || INK.todo,
      mid = y + ROW / 2
    mark(s.state, X + 6, mid)
    text(words, X + 20, mid, { size: 14, color, raw: 1 })
    if (STRUCK.has(s.state)) rect(X + 20, mid, mw(words, 14), 1, color)
    y += ROW
  }
  return y + 20
}
Object.assign(I, { ring: (g) => g.arc(10, 10, 7, 0, 7) })
Object.assign(G, { planInline })
