// One wallpaper picture of the grid in the chat: the current one is ringed in gold with a tick, the one under the pointer in white.

import { dirty, H_, st } from './appState.js'
import { disc, rect, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { imgPlane } from './markdownParser.js'
import { V } from './shared.js'
import { isFav, toggleFav } from './wallFavs.js'
import { removeUpload, setWall, thumbFor, wall } from './wallpaper.js'
import { thumbLabel } from './wallThumb.js'

/** one picture of the grid: the current one is ringed in gold with a tick, the one under the pointer in white */
export function tile(u, id, tx, ty, tw, th, removable, noCull) {
  if (V.dry || (!noCull && (ty - st.rightSc > V.H + 40 || ty + th - st.rightSc < 20))) return // only the pictures on screen are drawn
  // in the chat the grid is long: only the pictures on screen (and a screen either side) are asked for, nearest first, so none is stuck waiting
  if (noCull && (ty + th < V.clip[0] - 400 || ty > V.clip[1] + 400)) return
  const busy = wall.setting?.url === u, // chosen, and the picture is still loading
    on = u === wall.url && !busy,
    hv = H_(id),
    t = thumbFor(u),
    now = performance.now(),
    flash = wall.done?.url === u ? Math.max(0, 1 - (now - wall.done.at) / 900) : 0
  if (busy) {
    // the ring breathes while the picture loads
    rect(tx - 2, ty - 2, tw + 4, th + 4, '#e8b84a', { r: 4, opacity: 0.45 + 0.4 * Math.sin(now / 140) ** 2 })
  } else if (on || hv)
    rect(tx - 2, ty - 2, tw + 4, th + 4, on ? '#e8b84a' : '#d3d1cb', { r: 4, opacity: on ? 1 : 0.55 })
  if (t.state === 'ok') imgPlane(t, tx, ty, tw, th, 2)
  else {
    rect(tx, ty, tw, th, '#2d2d2b', { r: 2 })
    if (!busy)
      text(t.state === 'err' ? thumbLabel(u) : 'Loading…', tx + tw / 2, ty + th / 2, {
        size: 12,
        color: '#8c8a84',
        align: 'c',
      })
  }
  if (busy) {
    // click feel: the picture darkens at once and says what is happening, with the braille loader
    rect(tx, ty, tw, th, '#000000', { r: 2, opacity: 0.5 })
    // the label starts with the braille loader every "…" label gets (drawPrimitives.js)
    text('Setting wallpaper…', tx + tw / 2, ty + th / 2, { size: 12.5, weight: 500, color: '#f1efe9', align: 'c' })
  }
  if (on) {
    rect(tx + tw - 22, ty + 4, 18, 18, '#e8b84a', { r: 2 })
    icon('check', tx + tw - 13, ty + 13, 10.5, '#1f1f1e', 2.2)
  }
  if (flash > 0) {
    // it is set: a quick glow over the picture that fades
    rect(tx, ty, tw, th, '#e8b84a', { r: 2, opacity: 0.35 * flash })
    dirty()
  }
  hit(tx, ty, tw, th, id, () => {
    if (!busy) setWall(u)
  })
  // the one thing to do with a picture besides pressing it (which sets it): on its bottom edge while the pointer is on it, a heart to keep it as a favourite. A picture that is a favourite or the desktop's carries a small badge even when the pointer is away.
  const fav = isFav(u),
    hs = H_(`${id}s`),
    isDesk = st.settings.wallDesktopUrl === u,
    bar = hv || hs
  if (bar) {
    const bh = 24,
      by = ty + th - bh - 5,
      sw = 28,
      x0 = tx + 5
    rect(tx, by - 5, tw, bh + 10, '#000000', { r: 2, opacity: 0.5 })
    // the heart
    rect(x0, by, sw, bh, hs ? '#ff6b81' : '#1b1a18', { r: 6, opacity: 0.94 })
    icon('heart', x0 + sw / 2, by + bh / 2, 15, hs ? '#1b1a18' : '#ff6b81', 1.8, fav)
    hit(x0, by, sw, bh, `${id}s`, () => toggleFav(u))
  } else {
    if (fav) {
      disc(tx + tw - 14, ty + th - 14, 11, '#1b1a18', 0.8)
      icon('heart', tx + tw - 14, ty + th - 14, 13, '#ff6b81', 1.8, true)
    }
    if (isDesk) {
      rect(tx + 5, ty + th - 22, 58, 17, '#1b1a18', { r: 5, opacity: 0.8 })
      text('Desktop', tx + 34, ty + th - 13.5, { size: 10.5, weight: 500, color: '#e8b84a', align: 'c' })
    }
  }
  if (removable && (hv || H_(`${id}x`))) {
    // a small cross at the corner of one of your own pictures takes it out of your pictures
    const xh = H_(`${id}x`)
    disc(tx + 13, ty + 13, 9, xh ? '#e5534b' : '#1b1a18', 0.92)
    icon('x', tx + 13, ty + 13, 10, '#fefefe', 2)
    hit(tx + 3, ty + 3, 20, 20, `${id}x`, () => removeUpload(u))
  }
}
