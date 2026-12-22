// Animates the ZOD hexagon mark: it renders as a plain hexagon (straight
// outer boundary + a bowed triangular cutout in the middle) — the original
// static artwork — most of the time, then every few seconds has a chance to
// morph the outer edge and/or the inner cutout into some other regular
// polygon (3 to 9 sides), each independently, before settling back.
//
// The outer boundary is sampled at a fixed set of world angles and, at each
// one, evaluated against the closed-form radius of a regular polygon
// (apothem / cos(local angle from the nearest vertex)) rather than being
// built from that polygon's own N vertices. Two configs (say a hexagon and a
// heptagon) are then just two radius values at each of the same fixed
// angles, so morphing is a plain per-sample lerp — no vertex-correspondence
// problem regardless of N, and the result can never dip below the smaller
// shape's apothem or exceed the outer radius, so the icon never visibly
// shrinks or balloons as a whole.
//
// The inner cutout needs actual per-edge curvature (see `curveInward`), so
// it's built from its own true N vertices, bowed, and then resampled by arc
// length to a fixed point count before lerping — the same
// "match sample counts, not vertex counts" idea, just applied after bowing
// instead of before.

const HOLD_MS_MIN = 2600
const HOLD_MS_MAX = 3800
const MORPH_MS = 950
const CENTER = 256
const OUTER_R = 165
const BASE_ROTATION_DEG = -90 // vertex-up orientation
const SIDES_MIN = 3
const SIDES_MAX = 9
const ORIGINAL_SIDES_OUTER = 6
const ORIGINAL_SIDES_INNER = 3
const ORIGINAL_CHANCE = 0.7 // how often each shape resets to the plain logo instead of a random N
const OUTER_SAMPLES = 90
const INNER_SAMPLES = 90
const INNER_BOW = 0.8 // how far the inner cutout's edges bow in toward the center

function regularPolygon(sides, r, rotationDeg) {
  const rot = (rotationDeg * Math.PI) / 180
  const pts = []
  for (let i = 0; i < sides; i++) {
    const a = rot + (i * 2 * Math.PI) / sides
    pts.push([CENTER + r * Math.cos(a), CENTER + r * Math.sin(a)])
  }
  return pts
}

// Closed-form radius of a regular polygon (circumradius R, `sides` sides,
// rotated so a vertex points at `rotationDeg`) at world angle `theta`.
function polygonRadiusAt(theta, sides, rotationDeg, R) {
  const apothem = R * Math.cos(Math.PI / sides)
  const sector = (2 * Math.PI) / sides
  const rot = (rotationDeg * Math.PI) / 180
  let local = (theta - rot) % sector
  if (local < 0) local += sector
  return apothem / Math.cos(local - sector / 2)
}

const OUTER_ANGLES = Array.from({ length: OUTER_SAMPLES }, (_, k) => (k * 2 * Math.PI) / OUTER_SAMPLES)

function outerPoints(sides, flip) {
  const rotationDeg = BASE_ROTATION_DEG + (flip ? 180 / sides : 0)
  return OUTER_ANGLES.map((theta) => {
    const r = polygonRadiusAt(theta, sides, rotationDeg, OUTER_R)
    return [CENTER + r * Math.cos(theta), CENTER + r * Math.sin(theta)]
  })
}

// Resamples a closed polygon to `count` evenly-spaced points along its
// perimeter, so shapes traced by a different number of underlying points
// (e.g. bowed triangle vs. bowed heptagon) end up with arrays of matching
// length that can be lerped point-for-point.
function resample(pts, count) {
  const n = pts.length
  const cum = [0]
  for (let i = 0; i < n; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % n]
    cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]))
  }
  const total = cum[n]
  const out = []
  let seg = 0
  for (let k = 0; k < count; k++) {
    const target = (k / count) * total
    while (seg < n - 1 && cum[seg + 1] < target) seg++
    const segStart = cum[seg]
    const segLen = cum[seg + 1] - segStart
    const t = segLen === 0 ? 0 : (target - segStart) / segLen
    const a = pts[seg]
    const b = pts[(seg + 1) % n]
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
  }
  return out
}

// Traces a polygon's edges as quadratic curves bowed toward the center
// instead of straight lines, so each side scallops inward (like a rounded
// star/gear cutout) while the vertices themselves stay put.
function curveInward(vertices, bow, segmentsPerEdge = 16) {
  const n = vertices.length
  const pts = []
  for (let i = 0; i < n; i++) {
    const a = vertices[i]
    const b = vertices[(i + 1) % n]
    const midX = (a[0] + b[0]) / 2
    const midY = (a[1] + b[1]) / 2
    const ctrlX = midX + (CENTER - midX) * bow
    const ctrlY = midY + (CENTER - midY) * bow
    for (let s = 0; s < segmentsPerEdge; s++) {
      const t = s / segmentsPerEdge
      const it = 1 - t
      pts.push([it * it * a[0] + 2 * it * t * ctrlX + t * t * b[0], it * it * a[1] + 2 * it * t * ctrlY + t * t * b[1]])
    }
  }
  return pts
}

function innerPoints(sides, flip, scale) {
  const rotationDeg = BASE_ROTATION_DEG + (flip ? 180 / sides : 0)
  const verts = regularPolygon(sides, scale, rotationDeg)
  return resample(curveInward(verts, INNER_BOW), INNER_SAMPLES)
}

function innerScaleFor(outerSides) {
  return OUTER_R * Math.cos(Math.PI / outerSides)
}

function subpath(pts) {
  return `${pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(2)},${p[1].toFixed(2)}`).join('')}Z`
}

function easeInOutQuint(t) {
  return t < 0.5 ? 16 * t ** 5 : 1 - (-2 * t + 2) ** 5 / 2
}

function lerpPoints(a, b, t) {
  return a.map((p, i) => [p[0] + (b[i][0] - p[0]) * t, p[1] + (b[i][1] - p[1]) * t])
}

function randomInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1))
}

// Most cycles just reset to the plain, original-looking shape; the rest pick
// some other regular polygon (3 to 9 sides) and a random corner/edge flip.
function randomConfig(originalSides) {
  if (Math.random() < ORIGINAL_CHANCE) return { sides: originalSides, flip: false }
  return { sides: randomInt(SIDES_MIN, SIDES_MAX), flip: Math.random() < 0.5 }
}

function randomHold() {
  return HOLD_MS_MIN + Math.random() * (HOLD_MS_MAX - HOLD_MS_MIN)
}

// The `d` for one frame: outer boundary, then the inner cutout (evenodd fill
// punches the cutout out of the middle).
export function markPathD(outerPts, innerPts) {
  return subpath(outerPts) + subpath(innerPts)
}

// The morph loop itself, decoupled from "what to do with a frame".
//
// This is the ONE implementation of the mark's motion: the in-page logos
// (titlebar, composer, main page, boot splash) render a frame by writing a
// path's `d`, and the favicon — which can't animate an SVG in the tab strip
// at all — renders the same frames into a canvas and swaps the icon href.
// Both therefore move identically, forever, from a single schedule (hold →
// 950ms morph → hold …) instead of two copies that could drift apart.
//
// `onFrame({ outerPts, innerPts, morphing })` is called once with the base
// shape, on every rAF while morphing, and once more when a morph settles.
// Returns a `stop()` handle.
export function runMarkLoop(onFrame, { reducedMotion = false, active = () => true } = {}) {
  let outer = { sides: ORIGINAL_SIDES_OUTER, flip: false }
  let inner = { sides: ORIGINAL_SIDES_INNER, flip: false }
  let outerPts = outerPoints(outer.sides, outer.flip)
  let innerPts = innerPoints(inner.sides, inner.flip, innerScaleFor(outer.sides))
  let stopped = false
  let timer = null

  onFrame({ outerPts, innerPts, morphing: false })

  function scheduleNext(delay) {
    if (stopped || reducedMotion) return
    timer = setTimeout(morph, delay)
  }

  function morph() {
    if (stopped) return
    // a mark nobody can see (a hidden panel, a background tab) does not move: it waits and looks again at the next turn
    if (document.hidden || !active()) return scheduleNext(randomHold())
    const nextOuter = randomConfig(ORIGINAL_SIDES_OUTER)
    const nextInner = randomConfig(ORIGINAL_SIDES_INNER)
    const fromOuterPts = outerPts
    const toOuterPts = outerPoints(nextOuter.sides, nextOuter.flip)
    const fromInnerPts = innerPts
    const toInnerPts = innerPoints(nextInner.sides, nextInner.flip, innerScaleFor(nextOuter.sides))
    const start = performance.now()

    let lastDraw = 0
    function frame(now) {
      if (stopped) return
      // the mark moves at about 20 frames a second (a shape this small shows no more) and not at all in a hidden window: every frame is a
      // style recalculation, and with four marks on screen that was a fifth of an idle app
      if (document.hidden || (now - lastDraw < 48 && now - start < MORPH_MS)) {
        requestAnimationFrame(frame)
        return
      }
      lastDraw = now
      const t = Math.min(1, (now - start) / MORPH_MS)
      const e = easeInOutQuint(t)
      const o = lerpPoints(fromOuterPts, toOuterPts, e)
      const i = lerpPoints(fromInnerPts, toInnerPts, e)
      onFrame({ outerPts: o, innerPts: i, morphing: t < 1 })
      if (t < 1) {
        requestAnimationFrame(frame)
      } else {
        outer = nextOuter
        inner = nextInner
        outerPts = toOuterPts
        innerPts = toInnerPts
        scheduleNext(randomHold())
      }
    }
    requestAnimationFrame(frame)
  }

  scheduleNext(randomHold())

  return {
    stop() {
      stopped = true
      clearTimeout(timer)
    },
    // Current settled points — lets a consumer redraw (e.g. on a theme
    // change) without restarting the schedule.
    points() {
      return { outerPts, innerPts }
    },
  }
}
