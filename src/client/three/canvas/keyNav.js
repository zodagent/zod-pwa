// The whole window by keyboard. Everything on the canvas that can be pressed is a hit region; Tab and Shift+Tab walk them in reading order,
// the arrow keys move to the nearest one in that direction, Enter or Space presses the highlighted one (as a real click would, so text fields,
// sliders and menus behave the same), and a ring shows where you are. A press of the mouse puts the ring away.

import { dirty, st } from './appState.js'
import { MIR, px } from './bidi.js'
import { cv, ti } from './inputAndLoop.js'
import { V } from './shared.js'

let focus = null // { id, x, y }: the region the keyboard is on (its id, and where it was last seen)
let ring = null

const SKIP = /^(m:\d+:z|bd|mbox)$|^chatw$|^nav$/ // message hover areas, the page behind, drag handles: not something to press

const regions = () => {
  const list = V.regions || []
  const top = list.reduce((m, r) => Math.max(m, r.lay || 0), 0) // a pop-up is the only thing the keyboard reaches while it is open
  const seen = new Set()
  return list.filter((r) => {
    if (!(r.fn || r.kb || r.slider) || (r.lay || 0) !== top || SKIP.test(String(r.id))) return false
    if (r.w < 10 || r.h < 10 || r.w * r.h > 300000) return false
    const key = `${Math.round(r.x)}|${Math.round(r.y)}|${Math.round(r.w)}|${Math.round(r.h)}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
const mid = (r) => [r.x + r.w / 2, r.y + r.h / 2]

const inOrder = (a, b) => {
  const ra = Math.floor(mid(a)[1] / 26),
    rb = Math.floor(mid(b)[1] / 26)
  return ra - rb || a.x - b.x
}

const current = (list) => {
  if (!focus) return null
  const same = list.find((r) => r.id === focus.id)
  if (same) return same
  let best = null,
    bd = 1e9
  for (const r of list) {
    const [x, y] = mid(r),
      d = Math.hypot(x - focus.x, y - focus.y)
    if (d < bd) {
      bd = d
      best = r
    }
  }
  return bd < 80 ? best : null
}

const setFocus = (r) => {
  focus = r ? { id: r.id, x: mid(r)[0], y: mid(r)[1] } : null
  dirty()
}

/** Press a region the way a mouse would. */
const press = (r) => {
  const [x, y] = mid(r),
    base = { clientX: px(x), clientY: y, pointerType: 'mouse', button: 0, bubbles: true, pointerId: 1, isPrimary: true }
  cv.dispatchEvent(new PointerEvent('pointerdown', base))
  cv.dispatchEvent(new PointerEvent('pointerup', base))
}

const step = (dir) => {
  const list = regions().sort(inOrder),
    cur = current(list)
  if (!list.length) return
  const i = cur ? list.indexOf(cur) : -1
  setFocus(list[(i + dir + list.length) % list.length])
}

const toward = (dx, dy) => {
  const list = regions(),
    cur = current(list)
  if (!cur) return step(1)
  const [cx, cy] = mid(cur)
  let best = null,
    bs = 1e9
  for (const r of list) {
    if (r === cur) continue
    const [x, y] = mid(r),
      along = (x - cx) * dx + (y - cy) * dy,
      across = Math.abs((x - cx) * dy) + Math.abs((y - cy) * dx)
    if (along < 4) continue // not in that direction
    const score = along + across * 2.2
    if (score < bs) {
      bs = score
      best = r
    }
  }
  if (best) return setFocus(best)
  // nothing further that way on screen: scroll the area under the ring, and the next one comes into view
  if (dy)
    cv.dispatchEvent(
      new WheelEvent('wheel', { deltaY: dy * 140, clientX: px(cx), clientY: cy, bubbles: true, cancelable: true }),
    )
}

/** A slider moves a step with the arrows left and right. */
const nudge = (r, dir) => {
  const s = r.slider
  if (!s) return false
  const frac = (s.value != null ? (s.value - s.min) / (s.max - s.min) : 0.5) + dir * 0.05,
    x = s.x + Math.max(0, Math.min(1, frac)) * s.w,
    base = {
      clientX: px(x),
      clientY: mid(r)[1],
      pointerType: 'mouse',
      button: 0,
      bubbles: true,
      pointerId: 1,
      isPrimary: true,
    }
  cv.dispatchEvent(new PointerEvent('pointerdown', base))
  cv.dispatchEvent(new PointerEvent('pointerup', base))
  return true
}

const typing = () => !!st.kb && st.kb !== 'nav'

addEventListener(
  'keydown',
  (/** @type {KeyboardEvent & { target: any }} */ e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target?.closest?.('.zterm')) return
    const k = e.key
    if (k === 'Tab') {
      // in a text box Tab keeps its own meaning for a slash command or an open list; otherwise it leaves the box and walks the screen
      if (st.kb === 'input' && (st.input.startsWith('/') || (st.cg?.sg?.length && !st.pick))) return // and for a / or @ list that is open: Tab takes the highlighted row
      e.preventDefault()
      if (typing()) {
        st.kb = null
        ti.blur()
      }
      step(e.shiftKey ? -1 : 1)
      return
    }
    if (typing()) return
    if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'ArrowLeft' || k === 'ArrowRight') {
      // with nothing highlighted yet, the arrows keep their old job (the chat, the search results); once the ring is on, they move it
      if (!focus) return
      e.preventDefault()
      const cur = current(regions())
      if ((k === 'ArrowLeft' || k === 'ArrowRight') && cur && nudge(cur, k === 'ArrowRight' ? 1 : -1)) return
      toward(
        (k === 'ArrowRight' ? 1 : k === 'ArrowLeft' ? -1 : 0) * (MIR.on ? -1 : 1),
        k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : 0,
      )
      return
    }
    if ((k === 'Enter' || k === ' ') && focus) {
      const cur = current(regions())
      if (!cur) return
      e.preventDefault()
      e.stopImmediatePropagation()
      press(cur)
      return
    }
    if (k === 'Escape' && focus) setFocus(null) // (what else Escape closes is done by its own handler)
  },
  true,
)

cv.addEventListener('pointerdown', (e) => {
  if (e.isTrusted && focus) setFocus(null)
})

/** Draw the ring on the highlighted region (each frame: the region may have moved). */
export function drawFocusRing() {
  if (!focus) {
    if (ring) ring.style.display = 'none'
    return
  }
  const r = current(regions())
  if (!r) {
    if (ring) ring.style.display = 'none'
    return
  }
  if (!ring) {
    ring = document.createElement('div')
    ring.setAttribute('aria-hidden', 'true')
    ring.style.cssText =
      'position:fixed;pointer-events:none;border:2px solid #e8b84a;border-radius:9px;box-shadow:0 0 0 2px rgba(0,0,0,.5);z-index:50'
    document.body.appendChild(ring)
  }
  focus = { id: r.id, x: mid(r)[0], y: mid(r)[1] }
  Object.assign(ring.style, {
    display: 'block',
    left: `${r.x - 3}px`,
    top: `${r.y - 3}px`,
    width: `${r.w + 6}px`,
    height: `${r.h + 6}px`,
  })
}
