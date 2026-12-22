// Moving and resizing the frameless desktop window.
// The window has no native title bar or edges (titleBarStyle: 'hidden'), so the page does both itself: a press on an empty part of the top bar
// moves the window (a double click there maximizes or restores it), and a press on the outer few pixels resizes it from that edge or corner.
// Every change goes through the shell's own calls (winGetFrame, winSetFrame), which every system has, so this is a content update.
import { st } from './appState.js'
import { NATIVE } from './chatActions.js'
import { cv, pick } from './inputAndLoop.js'
import { BAR, CURSOR, edgeAt, resizeFrame } from './windowGeometry.js'

let drag = null // { kind: 'move' | edge, sx, sy, base, want, raf }

const bridge = () => (NATIVE() ? window.zodDesktop : null)

async function isMaximized() {
  try {
    return !!(await bridge()?.winIsMaximized?.())?.maximized
  } catch {
    return false
  }
}

function flush() {
  const d = drag
  if (!d) return
  d.raf = 0
  if (!d.want) return
  const f = d.want
  d.want = null
  bridge()?.winSetFrame?.(f)
}

function onDown(e) {
  if (e.button !== 0 || !bridge() || st.play) return
  const edge = edgeAt(e.clientX, e.clientY, window.innerWidth, window.innerHeight)
  let kind = edge
  if (!kind) {
    if (e.clientY > BAR) return
    const r = pick(e.clientX, e.clientY)
    // a button, a field or anything that draws a drag of its own keeps the press
    if (r && (r.fn || r.drag || r.kb || r.slider)) return
    kind = 'move'
  }
  e.stopImmediatePropagation()
  e.preventDefault()
  const d = { kind, sx: e.screenX, sy: e.screenY, base: null, want: null, raf: 0, id: e.pointerId }
  drag = d
  try {
    cv.setPointerCapture(e.pointerId)
  } catch {}
  void (async () => {
    // a maximized window is dragged back to its own size first, so it can be moved or resized
    if (await isMaximized()) {
      if (kind !== 'move') {
        drag = null
        return
      }
      await bridge()?.winUnmaximize?.()
    }
    try {
      d.base = await bridge().winGetFrame()
    } catch {
      drag = null
    }
  })()
}

function onMove(e) {
  const d = drag
  if (!d) {
    if (!bridge() || st.play) return
    const edge = edgeAt(e.clientX, e.clientY, window.innerWidth, window.innerHeight)
    if (edge) cv.style.cursor = CURSOR[edge]
    return
  }
  if (!d.base) return
  const dx = e.screenX - d.sx
  const dy = e.screenY - d.sy
  d.want =
    d.kind === 'move'
      ? { x: Math.round(d.base.x + dx), y: Math.round(d.base.y + dy), width: d.base.width, height: d.base.height }
      : resizeFrame(d.kind, d.base, dx, dy)
  if (!d.raf) d.raf = requestAnimationFrame(flush)
}

function onUp(e) {
  const d = drag
  if (!d) return
  drag = null
  if (d.raf) cancelAnimationFrame(d.raf)
  if (d.want) bridge()?.winSetFrame?.(d.want)
  try {
    cv.releasePointerCapture(e.pointerId)
  } catch {}
}

function onDouble(e) {
  if (!bridge() || st.play || e.clientY > BAR) return
  if (edgeAt(e.clientX, e.clientY, window.innerWidth, window.innerHeight)) return
  const r = pick(e.clientX, e.clientY)
  if (r && (r.fn || r.drag || r.kb || r.slider)) return
  bridge()?.winToggleMaximize?.()
}

// capture phase: the window's own press must run before the canvas's, which would take it as a click on the page
const life = new AbortController() // ends every listener below when the page is closed
window.addEventListener('pagehide', () => life.abort(), { once: true })
window.addEventListener('pointerdown', onDown, { capture: true, signal: life.signal })
window.addEventListener('pointermove', onMove, { signal: life.signal })
window.addEventListener('pointerup', onUp, { signal: life.signal })
window.addEventListener('pointercancel', onUp, { signal: life.signal })
window.addEventListener('dblclick', onDouble, { signal: life.signal })
