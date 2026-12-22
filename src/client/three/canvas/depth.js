// ── Depth: the page is a stack of real 3D layers ──────────────────────────────────────────────────────────────────────────────────────────
// The camera (renderCore.js) looks at the page from CAM_D pixels away with the plane z = 0 held exactly on the screen's pixels, so flat things look the
// same as ever. Three layers sit at different depths along z:
//   0  the page itself (header, chat, docked panels)          1  panels that come forward: side panels opened over the page, pop-ups
//   2  what is always in front of the panels: menus, hover, ripples, toasts
// When a panel opens over the page (V.FOCUS goes from 0 to 1) the page is pushed back, the panel flies forward out of the depth, and the
// pointer moves the camera a little, so the layers slide against each other (parallax). Everything here is subtle on purpose: it says where you are
// and how to get back, and it stays out of the way (no motion at all with "reduce motion", and nothing moves while the pointer is away).

import { st } from './appState.js'
import { CAM_D, cam, pnl, scene, setCamView, top, ui } from './renderCore.js'
import { G, V } from './shared.js'

const AMP_X = 90, // how far the camera slides sideways (pixels) with the pointer at the screen's edge
  AMP_Y = 60,
  FLY = 240 // how far behind the page a panel starts, and flies forward from

const D3 = { px: 0, py: 0, ox: 0, oy: 0, k: 0, W: 0, H: 0, force: true, moving: false }

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))

/** The depth (z) and the on-screen size (1 = natural) of each layer at focus `f`. */
// (the page and the top layer stay exactly at z = 0: scroll areas are cut by clip lines that do not move with a layer, so a layer that is scaled would lose its edges)
const zOf = (lay, f) => (lay === 1 ? -(1 - f) * FLY : 0)
const sizeOf = (lay, f) => (lay === 1 ? 0.92 + 0.08 * f : 1)

/** A window resize (or anything else that moves the camera) asks for the layers to be placed again. */
export const nudgeDepth = () => {
  D3.force = true
}

/** At rest a panel drifts a few pixels sideways against the page as the pointer moves (sideways only, so the clip lines still fit). */
const drift = (lay, f) => (lay === 1 ? D3.px * 6 * f : 0)

function place(g, lay, f) {
  const z = zOf(lay, f),
    s = (sizeOf(lay, f) * (CAM_D - z)) / CAM_D // (what the camera's perspective takes away, the group's own scale gives back)
  g.scale.set(s, s, 1)
  g.position.set((V.W / 2) * (1 - s) + drift(lay, f), (-V.H / 2) * (1 - s), z)
  g.updateMatrixWorld(true)
}

/** Each frame: ease the pointer's sway, and put the camera and the three layers where they belong. */
export function updateDepth(dt) {
  const still = !!G.reduced?.() || !st.mouseIn || st.play || !st.mouse,
    tx = still ? 0 : clamp((st.mouse[0] / V.W - 0.5) * 2, -1, 1),
    ty = still ? 0 : clamp((st.mouse[1] / V.H - 0.5) * 2, -1, 1),
    k = 1 - Math.exp(-dt * 4)
  D3.px += (tx - D3.px) * k
  D3.py += (ty - D3.py) * k
  if (Math.abs(D3.px - tx) < 0.002) D3.px = tx
  if (Math.abs(D3.py - ty) < 0.002) D3.py = ty
  D3.moving = D3.px !== tx || D3.py !== ty
  const f = clamp(V.FOCUS || 0, 0, 1),
    ox = D3.px * AMP_X,
    oy = D3.py * AMP_Y
  if (!D3.force && ox === D3.ox && oy === D3.oy && f === D3.k && D3.W === V.W && D3.H === V.H) return
  D3.force = false
  D3.ox = ox
  D3.oy = oy
  D3.k = f
  D3.W = V.W
  D3.H = V.H
  setCamView(V.W, V.H, ox, oy)
  place(ui, 0, f)
  place(pnl, 1, f)
  place(top, 2, f)
}

/** Where a point of the screen is on a layer (the layer is slid and zoomed a little by the depth): hit regions are tested in the layer's own pixels. */
export function layerPoint(lay, x, y) {
  const f = D3.k
  if (!f && !D3.ox && !D3.oy) return [x, y]
  const q = CAM_D / (CAM_D - zOf(lay, f)),
    a = sizeOf(lay, f),
    cx = V.W / 2,
    cy = V.H / 2
  return [cx + (x - cx - D3.ox * (1 - q) - drift(lay, f)) / a, cy + (y - cy - D3.oy * (1 - q)) / a]
}

/** Does the scene need drawing again because of the depth (the sway is still settling)? */
export const depthBusy = () => D3.moving

/** The pointer's sway as -1…1 on each axis (the wallpaper uses it too). */
export const sway = () => [D3.px, D3.py]

/** Draw the scene: every layer in one plain render (no blur or dimming: the page behind a panel stays sharp, so the blobs keep their look). */
export function renderDepth(renderer) {
  cam.layers.enableAll() // (the panels and the top layer are on layers 1 and 2)
  renderer.render(scene, cam)
}
