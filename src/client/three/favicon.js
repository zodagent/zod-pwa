// Animated favicon — the browser-tab icon plays the SAME mark animation as
// the logos in the page (titlebar, composer, main page, boot splash).
//
// Why this file exists: a tab-strip favicon can't be animated by CSS, by
// SMIL, or by an inline SVG — the browser rasterises the icon once and never
// re-runs its animation. The only mechanism that actually moves is swapping
// the `<link rel="icon">` href for a fresh bitmap. So we paint the mark into
// an offscreen canvas with the exact geometry from logo-anim.js and commit a
// new PNG data URL whenever a frame changes.
//
// Two things keep this cheap enough to be unremarkable:
//   • Frames are only produced during a morph (~950ms every 3–6s). During a
//     hold the mark is static, so nothing is redrawn and nothing is
//     committed at all.
//   • During a morph, frames are committed at the same ~60fps the in-page
//     logos repaint at, so the tab icon doesn't read as a stuttering copy
//     of the animation it's supposed to match.
//
// Colours come from the theme's own custom properties (never a hardcoded
// brand pair) — the same rule `_setFavicon` had — so the tab icon follows
// custom/light themes like everything else.
import { markPathD, runMarkLoop } from './logoMorph.js'

// Artwork space is 512×512 (logo-anim's CENTER/OUTER_R live in it); the
// bitmap is rendered smaller so the PNG stays a couple of KB.
const ART = 512
const SIZE = 64
const ART_RADIUS = 102 // rx of the background plate, same as the old SVG
// Frame pacing during a morph. The in-page logos repaint on every rAF, and
// the favicon is supposed to read as the SAME animation — at 90ms it looked
// like a stuttering version of it. 16ms is one frame, i.e. identical
// cadence; the browser still coalesces tab-strip repaints on its side, and
// a 64px toDataURL costs well under a millisecond, so this is not a load.
const COMMIT_MS = 16

let canvas = null
let ctx = null
let link = null
let loop = null
let lastCommit = 0
let hidden = false
let needsCommit = false

// The page tells it the colours (the plate and the mark), so the tab icon follows the theme like everything else.
let colors = () => ({ bg: '#1d1c1b', fg: '#e8b84a' })

function ensureCanvas() {
  if (canvas) return
  canvas = document.createElement('canvas')
  canvas.width = SIZE
  canvas.height = SIZE
  ctx = canvas.getContext('2d')
  // Everything below is authored in the 512 artwork space.
  ctx.setTransform(SIZE / ART, 0, 0, SIZE / ART, 0, 0)
}

function plate(r) {
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath()
    ctx.roundRect(0, 0, ART, ART, r)
    return
  }
  // roundRect is newer than some of the WebViews this ships in.
  ctx.beginPath()
  ctx.moveTo(r, 0)
  ctx.arcTo(ART, 0, ART, ART, r)
  ctx.arcTo(ART, ART, 0, ART, r)
  ctx.arcTo(0, ART, 0, 0, r)
  ctx.arcTo(0, 0, ART, 0, r)
  ctx.closePath()
}

function commit() {
  if (!link || !canvas) return
  lastCommit = performance.now()
  needsCommit = false
  try {
    // toDataURL() already yields `data:image/png;base64,…`. That `;base64`
    // matters: without it the payload is parsed as PERCENT-ENCODED text, so
    // the browser decodes garbage, fails the image load and drops the tab
    // icon entirely. (Appending base64 text to a bare `data:image/png,`
    // prefix is the classic way to get a favicon that "just disappears".)
    const url = canvas.toDataURL('image/png')
    // The <link> is declared type="image/svg+xml" in head.html; leave that
    // type on a PNG data URL and some consumers honour the declared type
    // over the sniffed one. Keep the declaration in sync with what we hand it.
    if (link.type !== 'image/png') link.type = 'image/png'
    link.href = url
  } catch (e) {
    // A canvas tainted by a cross-origin wallpaper/background could throw
    // here; leave the static theme-coloured SVG in place rather than
    // leaving the tab with a dead icon.
    console.warn('[favicon] canvas export failed:', e)
  }
}

function paint({ outerPts, innerPts }) {
  if (!ctx) return
  ctx.clearRect(0, 0, ART, ART)
  const c = colors()
  ctx.fillStyle = c.bg
  plate(ART_RADIUS)
  ctx.fill()
  ctx.fillStyle = c.fg
  // `evenodd`, not the canvas default `nonzero`. The mark is TWO subpaths
  // (outer boundary + inner cutout) that wind the same way, so a nonzero
  // fill paints straight over the cutout and the icon renders as a SOLID
  // polygon — which is exactly why it didn't look like the logo. The SVG in
  // the page carries fill-rule="evenodd"; this has to say the same thing.
  ctx.fill(new Path2D(markPathD(outerPts, innerPts)), 'evenodd')
}

function frame(f) {
  paint(f)
  if (!f.morphing) {
    // A settled frame is the one a user is most likely to catch a glimpse
    // of — always commit it, whatever the throttle says.
    commit()
    return
  }
  if (hidden) return
  const now = performance.now()
  if (now - lastCommit >= COMMIT_MS) commit()
  else needsCommit = true
}

function flushPending() {
  if (needsCommit && !hidden) commit()
}

/** Paint the current frame again after a theme change. */
export function refreshFavicon() {
  if (!loop) return
  paint(loop.points())
  commit()
}

// Start the tab-icon animation. Safe to call once; safe to call before or
// after setFaviconTheme().
export function startFaviconAnimation(getColors) {
  if (loop || typeof document === 'undefined' || !document.createElement) return
  if (getColors) colors = getColors
  link = document.querySelector('link[rel="icon"]')
  ensureCanvas()

  const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

  loop = runMarkLoop(frame, { reducedMotion })

  // A tab that's in the background is never rasterised — stop paying for
  // frames while hidden, then catch up with one commit on return.
  const life = new AbortController()
  window.addEventListener('pagehide', () => life.abort(), { once: true })
  document.addEventListener(
    'visibilitychange',
    () => {
      hidden = document.hidden
      if (!hidden) flushPending()
    },
    { signal: life.signal },
  )

  return loop
}
