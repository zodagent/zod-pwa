import * as THREE from 'three'
import { APPS } from './appCatalog.js'
import { dirty, H_, navBack, navSync, saveLayout, st } from './appState.js'
import { cx } from './bidi.js'
import { caretReset, pressAt, put } from './caret.js'
import { setRight, setSidebar } from './chatActions.js'
import { layerPoint, nudgeDepth } from './depth.js'
import { computeGaps, disc, drawHoverBlob, drawRipples, GCACHE, recentAnchor, TR } from './drawPrimitives.js'
import { drawHandles, drawSplitGrip, scrim } from './handles.js'
import { hit, icon } from './hitRegions.js'
import { drawHeader, drawHeaderRight, drawMain } from './mainLayout.js'
import { drawModal, drawSearchPage } from './modals.js'
import { drawOverlay, drawPlayHud, drawSideRail, menuState } from './overlays.js'
import { appPage } from './pages.js'
import { AN, anim, DPR, ELB, easeBack, fx, LAYERS, SH, SHL, setCamView, setClip, withFx } from './renderCore.js'
import { clearSelect, drawSelection, startSelect } from './selectText.js'
import { isFull } from './settingsPage.js'
import { G, V } from './shared.js'
import { drawSide } from './sidebar.js'
import { clamp, layout } from './uiControls.js'
import { dust, play } from './zodPlay.js'

const bodyAt = (x, y) => {
  for (let i = play.bodies.length - 1; i >= 0; i--) {
    const b = play.bodies[i]
    if (!b.dust && Math.abs(x - b.x) <= b.w / 2 && Math.abs(y - b.y) <= b.h / 2) return b
  }
  return null
}

function playDown(e) {
  const x = cx(e),
    y = e.clientY
  st.mouse = [x, y]
  play.down = true
  play.shift = e.shiftKey
  const r = pick(x, y)
  if (r?.fn) {
    r.fn()
    return
  }
  const b = bodyAt(x, y),
    now = performance.now()
  if (b && now - play.lastTap < 320 && play.lastB === b) {
    dust(b, false)
    play.grab = null
    play.lastTap = 0
    return
  }
  play.lastTap = now
  play.lastB = b
  if (b && !e.shiftKey) {
    play.grab = { b, ox: x - b.x, oy: y - b.y }
    play.bodies.push(play.bodies.splice(play.bodies.indexOf(b), 1)[0])
    b.mesh.renderOrder = 1e6 + 20
  }
}

let prevRight = false
let prevPm = false
const PANEL_MODALS = ['settings', 'wallpaper', 'shortcuts', 'models', 'connector']

export function playMove(e) {
  st.mouse = [cx(e), e.clientY]
  play.shift = e.shiftKey
  const r = pick(cx(e), e.clientY)
  cv.style.cursor = r ? 'pointer' : play.grab ? 'grabbing' : bodyAt(cx(e), e.clientY) ? 'grab' : 'default'
  if (play.down && e.shiftKey && !play.grab) {
    const b = bodyAt(cx(e), e.clientY)
    if (b) dust(b, true)
  }
  const id = r ? r.id : null
  if (id !== st.hover) {
    st.hover = id
    dirty()
  }
}

export function playUp() {
  play.down = false
  if (play.grab) {
    const b = play.grab.b
    b.vx = clamp(b.vx, -3200, 3200)
    b.vy = clamp(b.vy, -3200, 3200)
    play.grab = null
  }
}

/* ---------- build / loop ---------- */
const BRL = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']

let brlI = -1
let brlSec = -1

export function brailleTick() {
  if (!st.busy && !spinner.visible) return
  const i = Math.floor(performance.now() / 80) % BRL.length
  if (i === brlI) return
  brlI = i
  if (st.busy && Math.floor(performance.now() / 1000) !== brlSec) {
    brlSec = Math.floor(performance.now() / 1000)
    dirty() // the seconds in the message box
  }
  const m = spinner.material.map,
    g = m.image.getContext('2d')
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.clearRect(0, 0, 64, 64)
  g.fillStyle = '#e8b84a'
  g.font = '700 54px "DejaVu Sans Mono","Noto Sans Symbols 2",monospace'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(BRL[i], 32, 36)
  m.needsUpdate = true
}

export const spinner = new THREE.Mesh(
  new THREE.PlaneGeometry(16, 16),
  new THREE.MeshBasicMaterial({ transparent: true, depthTest: false }),
)
;(() => {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')
  g.scale(4, 4)
  g.lineWidth = 2
  g.strokeStyle = '#4f86e8'
  g.lineCap = 'round'
  g.beginPath()
  g.arc(8, 8, 5.5, 0, Math.PI * 1.5)
  g.stroke()
  spinner.material.map = new THREE.CanvasTexture(c)
  spinner.material.map.colorSpace = THREE.SRGBColorSpace
  spinner.material.map.generateMipmaps = false
  spinner.material.map.minFilter = THREE.LinearFilter
  spinner.renderOrder = 1e7
  spinner.scale.set(1.3, 1.3, 1)
  fx.add(spinner)
})()

export function stepRuler(dt) {
  const n = st.navItems ? st.navItems.length : 0
  if (!n || st.view !== 'chat' || !st.rlGeom) return false
  if (!st.rlA || st.rlA.length !== n) st.rlA = new Array(n).fill(0)
  const hv = st.hover === 'nav' || (st.drag && st.drag.k === 'navbar')
  let moving = false
  st.rlHov = st.rlHov || 0
  if (hv && st.rlHov < 0.03) st.rlSeed = Math.random()
  const th = hv ? 1 : 0
  st.rlHov += (th - st.rlHov) * Math.min(1, dt * 9)
  if (Math.abs(th - st.rlHov) > 0.01) moving = true
  else st.rlHov = th
  const g = st.rlGeom,
    maxOff = Math.max(0, n - (g.vis || n))
  {
    // the window follows the message you are on; while the pointer is on the ruler it stays put, and pointing at its top or bottom end scrolls it
    let tg = st.rlOff || 0
    if (!hv && st.rlCur != null && Date.now() - (st.rlManual || 0) > 1200)
      tg = clamp(st.rlCur - ((g.vis || n) - 1) / 2, 0, maxOff)
    else if (hv) {
      const rel = (st.mouse[1] - g.top) / Math.max(1, g.avail || 1)
      if (rel < 0.2) tg = clamp(tg - ((0.2 - rel) / 0.2) * 14 * dt, 0, maxOff)
      else if (rel > 0.8) tg = clamp(tg + ((rel - 0.8) / 0.2) * 14 * dt, 0, maxOff)
    }
    const cur0 = st.rlOff || 0,
      nx = hv ? tg : cur0 + (tg - cur0) * Math.min(1, dt * 6)
    if (Math.abs(nx - cur0) > 0.002) {
      st.rlOff = nx
      moving = true
    }
  }
  for (let i = 0; i < n; i++) {
    const y = g.top + (i - (g.off || 0) + 0.5) * g.gap,
      target = hv ? Math.exp(-(((y - st.mouse[1]) / 34) ** 2)) : 0,
      d = target - st.rlA[i]
    if (Math.abs(d) > 0.004) {
      st.rlA[i] += d * Math.min(1, dt * 13)
      moving = true
    } else st.rlA[i] = target
  }
  return moving
}

export function stepScroll(dt) {
  // the sidebar (list or rail) scrolls on its own while the pointer rests near its top or bottom end, faster the nearer the end, like the
  // message navigator
  if (
    !V.SPLIT &&
    st.sidebar &&
    st.sbDock &&
    !st.drag &&
    !st.menu &&
    !st.modal &&
    st.mouse[0] < V.SBW &&
    st.sideMax > 0
  ) {
    const t0 = st.sbMini ? 140 : 56,
      b0 = st.sbMini ? V.H - 112 : V.SVB,
      rel = (st.mouse[1] - t0) / Math.max(1, b0 - t0)
    let v = 0
    if (rel >= 0 && rel < 0.22) v = -((0.22 - rel) / 0.22)
    else if (rel > 0.78 && rel <= 1) v = (rel - 0.78) / 0.22
    if (v) {
      st.sideT = null
      st.sideSc = clamp(st.sideSc + v * 1500 * dt, 0, st.sideMax)
      st.dirty = true
    }
  }
  // the sidebar glides to where the wheel sent it
  if (st.sideT != null) {
    const dd = st.sideT - st.sideSc
    if (Math.abs(dd) < 0.5) {
      st.sideSc = st.sideT
      st.sideT = null
    } else st.sideSc += dd * Math.min(1, dt * 11)
    st.dirty = true
  }
  if (st.scrollTo == null) return st.sideT != null
  const cur = Math.min(st.chatSc, st.chatMax),
    tgt = clamp(st.scrollTo, 0, st.chatMax),
    d = tgt - cur
  if (Math.abs(d) < 1) {
    st.chatSc = tgt
    st.scrollTo = null
  } else st.chatSc = cur + d * Math.min(1, dt * 10)
  return true
}

export function build() {
  caretReset()
  st.dirty = false
  saveLayout()
  navSync()
  if (window.__zdbg) window.__zdbg.length = 0
  /* materials are NOT disposed: disposing the last user of a program makes three delete and relink it every rebuild */
  const drop = (m) => {
    if (!m.geometry)
      m.children.forEach(drop) // (a group, such as a card of the chat deck, holds the meshes)
    else if (!m.geometry.userData.cached) m.geometry.dispose()
  }
  for (const g of LAYERS) while (g.children.length) drop(g.children.pop())
  V.LAYER = 0
  V.FOCUS = 0
  if (GCACHE.size > 1500) {
    GCACHE.forEach((g) => {
      g.dispose()
    })
    GCACHE.clear()
  }
  V.GLOWN = 0
  V.BUILDN++
  V.OCC = []
  V.order = 0
  V.regions = []
  V.dry = false
  TR.length = 0
  V.OX = 0
  V.OY = 0
  V.GA = 1
  V.GS = 1
  V.GDY = 0
  V.NOHIT = false
  V.NOSHIFT = false
  // one panel at a time, with memory: a panel-like pop-up (settings, wallpapers, shortcuts…) puts the right panel away and closing it brings that
  // panel back; opening the right panel while one of them is open replaces it
  {
    const pm = PANEL_MODALS.includes(st.modal?.type)
    if (pm && !prevPm && st.right) {
      st.rightWas = true
      st.right = false
    } else if (pm && st.right && !prevRight) {
      st.modal = null
      st.rightWas = false
    }
    prevPm = pm
    prevRight = st.right
  }
  layout()
  setClip(0, V.H)
  {
    const ms = menuState()
    st.ms = ms
    // a menu opens over the page: nothing under it is pushed down or aside (it is drawn on top, with its own background)
    SH.value.set(0, 0, 0, 0)
    SHL.value = 0
  }
  const vkey = `${st.view}|${st.view === 'chat' ? st.sel : ''}`
  if (st.lastVK !== vkey) {
    if (st.lastVK != null && AN.pv) AN.pv.v = 0
    st.lastVK = vkey
  }
  const pk = anim('pv', 1, 10)
  withFx({ a: pk, dy: (1 - pk) * 14 }, drawMain)
  if (!V.SPLIT) {
    const sbo = anim('sbo', st.sidebar && !st.sbDock ? 1 : 0, 13),
      rpo = anim('rpo', st.right && !st.rpDock ? 1 : 0, 13)
    if (rpo > 0.01) scrim(() => setRight(false), rpo)
    if (sbo > 0.01) scrim(() => setSidebar(false), sbo)
    const sk = st.sbDock ? AN.sbk.v : sbo
    // a side panel that opens over the page comes forward: the page behind it is pushed back and blurred (depth.js)
    V.FOCUS = Math.max(rpo, sbo)
    if (sk > 0.01) {
      V.OX = -Math.round((1 - ELB(sk)) * V.SBW)
      V.LAYER = st.sbDock ? 0 : 1
      if (st.sbMini && st.sbDock) drawSideRail()
      else drawSide()
      V.LAYER = 0
      V.OX = 0
    }
  }
  drawHeader()
  drawHeaderRight()
  if (!V.SPLIT) drawHandles()
  withFx({ a: pk, dy: (1 - pk) * 14 }, () => {
    const page = () => {
      if (st.view === 'Search') drawSearchPage()
      else if (APPS[st.view]) appPage(st.view)
    }
    if (V.SPLIT) {
      const Ws = V.W,
        Hs = V.H
      V.W = Ws - V.CPW - 22
      V.H = Hs - 28
      V.PGY = 28
      V.OX = 8
      page()
      V.OX = 0
      V.PGY = 0
      V.W = Ws
      V.H = Hs
    } else page()
  })
  if (V.SPLIT) drawSplitGrip()
  else if (isFull() && V.W >= 900 && st.cpHide) {
    const bx = V.W - 30,
      by = Math.round(V.H / 2),
      hv = H_('cpo')
    disc(bx, by, 19, hv ? '#3a3a38' : '#2a2928', 1)
    icon('chat', bx, by, 18, hv ? '#ffffff' : '#cfcdc7', 1.4)
    hit(bx - 19, by - 19, 38, 38, 'cpo', () => {
      st.cpHide = false
      dirty()
    })
  }
  V.NOSHIFT = true
  if (st.modal && st.modal !== st.mSeen) {
    st.mSeen = st.modal
    st.mAnchor = recentAnchor(V.W / 2, V.H / 2, 1e9) || [V.W / 2 - 50, V.H * 0.32, 100, 10]
  }
  if (st.modal) st.mGhost = st.modal
  const mk = anim('mk', st.modal ? 1 : 0, 14)
  if (mk > 0.01 && st.mGhost) {
    const _e = easeBack(Math.min(1, mk)),
      m0 = st.modal
    V.NOHIT = !m0
    if (!m0) st.modal = st.mGhost
    V.FOCUS = Math.max(V.FOCUS, clamp(mk, 0, 1))
    V.LAYER = 1
    withFx({ a: clamp(mk * 1.6, 0, 1) }, drawModal)
    if (!m0) st.modal = null
    V.NOHIT = false
  }
  V.LAYER = 2
  drawSelection()
  drawOverlay()
  drawHoverBlob()
  st.gapL = computeGaps()
  st.attC = [] /* attractor list is unused while the liquid slots are disabled */
  drawRipples()
  V.LAYER = 0
  if (st.play) drawPlayHud()
  if (!st.busy) spinner.visible = false
}

export function fit() {
  V.W = innerWidth
  V.H = innerHeight
  // the drawing buffer is a whole number of device pixels and the canvas is exactly that big: with a fractional pixel ratio (125 %, browser zoom)
  // a canvas sized in plain CSS pixels is stretched a hair to the screen, and every letter is smeared by the resampling
  const bw = Math.floor(V.W * DPR),
    bh = Math.floor(V.H * DPR)
  V.renderer.setSize((bw + 1e-4) / DPR, (bh + 1e-4) / DPR)
  setCamView(bw / DPR, bh / DPR)
  nudgeDepth()
}

export const pick = (x, y) => {
  for (let i = V.regions.length - 1; i >= 0; i--) {
    const r = V.regions[i],
      [px, py] = layerPoint(r.lay || 0, x, y) // (a layer is slid and zoomed a little by the depth)
    if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) return r
  }
  return null
}

/* ---------- input ---------- */
export const cv = V.renderer.domElement

cv.style.touchAction = 'none'

// a text area, not an input: a single-line input throws away the line breaks of whatever is pasted (a message of headings and lists arrived as one line)
export const ti = document.createElement('textarea')
ti.rows = 1
// invisible text sink so phones can raise their keyboard
ti.style.cssText =
  'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;border:0;padding:0;pointer-events:none;resize:none;overflow:hidden'

ti.autocapitalize = 'off'

ti.autocomplete = 'off'

ti.setAttribute('aria-hidden', 'true')

document.body.appendChild(ti)

export function focusSink() {
  st.caret = true // a field that just got the keyboard shows its cursor at once, then it blinks
  dirty()
  try {
    ti.focus({ preventScroll: true })
  } catch (_e) {}
}

function typeInto(t) {
  if (!st.kb) return
  t = st.kb === 'input' ? t.replace(/\r\n?/g, '\n') : t.replace(/[\r\n]+/g, ' ')
  put(t)
  dirty()
}

ti.addEventListener('input', () => {
  typeInto(ti.value)
  ti.value = ''
})

let lastClick = { id: null, t: 0 }
let lastText = { id: null, t: 0, x: 0, y: 0 }
let lastSel = { t: 0, x: 0, y: 0, n: 0 }
// a press on a button or a row is its own; on empty canvas or a plain area it may start a text selection
const selectable = (r) => !r || (r.cur === 'default' && !r.drag && !r.slider && !r.rowDrag)
V.press = null

cv.addEventListener('pointerdown', (e) => {
  if (e.button === 3) {
    e.preventDefault()
    navBack()
    return
  }
  st.down = true
  if (st.play) {
    cv.setPointerCapture(e.pointerId)
    playDown(e)
    return
  }
  const r = pick(cx(e), e.clientY),
    touch = e.pointerType !== 'mouse'
  // a press outside the notifications, settings, wallpapers or shortcuts panel puts it away (a press on a row that opens one of them, or on the
  // bell that toggles notifications, just brings it back)
  if (
    st.right &&
    st.tab >= 1 &&
    !st.modal &&
    cx(e) < V.W - Math.max(V.RW, V.RPW) - 2 &&
    !(r && /^(tl\d+|nfold|set|wall|hbbell)/.test(String(r.id)))
  )
    setRight(false)
  // a press anywhere outside an open sidebar drawer (the account) closes it
  {
    const rid = r ? String(r.id) : ''
    if (st.acctOpen && !(rid === 'usr' || /^ac\d+$/.test(rid))) st.acctOpen = false
  }
  V.press = { x: cx(e), y: e.clientY, last: e.clientY, r, moved: false, touch }
  // a press on the text field that already has the keyboard puts the caret there (a double click picks the word); dragging selects
  if (r?.kb && r.kb === st.kb) {
    const now0 = performance.now(),
      dbl =
        lastText.id === r.id && now0 - lastText.t < 350 && Math.hypot(cx(e) - lastText.x, e.clientY - lastText.y) < 6
    lastText = { id: r.id, t: now0, x: cx(e), y: e.clientY }
    if (pressAt(cx(e), e.clientY, dbl)) V.press.tsel = true
  } else if (r?.kb) clearSelect()
  else {
    // text that is only drawn (a message, a label) can be selected: a drag, a double click for a word, a triple click for a line
    const now1 = performance.now(),
      near = Math.hypot(cx(e) - lastSel.x, e.clientY - lastSel.y) < 6 && now1 - lastSel.t < 450
    lastSel = { t: now1, x: cx(e), y: e.clientY, n: near ? lastSel.n + 1 : 1 }
    if (selectable(r) && startSelect(cx(e), e.clientY, lastSel.n)) {
      V.press.sel = true
      st.kb = null // the keyboard leaves the text box: Ctrl+C copies the selection
      ti.blur()
    } else clearSelect()
  }
  st.pressId = r ? r.id : null
  dirty()
  st.lastHit = r && r.w * r.h < 140000 ? { x: r.x, y: r.y, w: r.w, h: r.h, t: performance.now() } : null
  st.mouse = [cx(e), e.clientY]
  if (r?.drag) {
    try {
      cv.setPointerCapture(e.pointerId)
    } catch (_) {}
    const now = performance.now()
    if (r.dbl && lastClick.id === r.id && now - lastClick.t < 350) {
      r.dbl()
      V.press = null
      return
    }
    lastClick = { id: r.id, t: now }
    st.drag = {
      k: r.drag,
      id: r.id,
      sl: r.slider,
      cb: r.cbar,
      lx: cx(e),
      ly: e.clientY,
      x0: cx(e),
      shift: e.shiftKey,
      y0: e.clientY,
      sc0: Math.min(st.chatSc, st.chatMax),
    }
    if (r.slider || r.drag === 'navbar') applyDrag(cx(e), e.clientY)
  }
})

export function applyDrag(x, y) {
  const d = st.drag
  if (!d) return
  if (d.k === 'sb') {
    if (x < 150)
      st.sidebar = false // dragged narrow: it closes
    else {
      st.sbW = clamp(x, 240, Math.min(560, V.W - 480 - (st.right && st.rpDock ? (st.rpMini ? 56 : st.rpW) : 0)))
    }
  } else if (d.k === 'rp') {
    const rw = V.W - x
    if (rw < 140) st.rpMini = true
    else if (!st.rpMini || rw > 180) {
      st.rpMini = false
      st.rpW = clamp(rw, 260, Math.min(560, V.W - 480 - (st.sidebar && st.sbDock ? (st.sbMini ? 46 : st.sbW) : 0)))
    }
  } else if (d.k === 'chatbar') {
    const cb = d.cb,
      k = st.chatMax / Math.max(1, cb.vh - cb.th)
    st.chatSc = clamp(d.sc0 + (y - d.y0) * k, 0, st.chatMax)
    st.stick = st.chatSc >= (st.chatFollow ?? st.chatMax) - 30
  } else if (d.k === 'navbar') {
    const nv = d.cb,
      i = clamp(Math.floor((y - nv.top) / nv.gap + (st.rlOff || 0)), 0, nv.n - 1),
      it = st.navItems[i]
    if (it) {
      st.scrollTo = clamp(it.y + 17, 0, st.chatMax)
      st.stick = st.scrollTo >= (st.chatFollow ?? st.chatMax) - 30
    }
  } else if (d.k === 'chatw') st.chatW = clamp(Math.round((d.cb.w0 + 2 * (x - d.x0)) / 10) * 10, 480, 1200)
  else if (d.k === 'cp') st.cpW = clamp(V.W - x, 340, Math.min(640, V.W - 460))
  else if (d.k === 'slider') {
    const s = d.sl,
      v = clamp(s.min + ((x - s.x) / s.w) * (s.max - s.min), s.min, s.max)
    ;(s.obj || st)[s.key] = s.step ? Math.round(v / s.step) * s.step : Math.round(v)
  }
  dirty()
}

Object.assign(G, { BRL, focusSink, spinner })
