// The switches of the composer's bar, also used in the sidebar: one faint, flat shape with its sides in it, only the words of the side in use lit.

import { folderNow, H_ } from './appState.js'
import { folderLabel, lastFolderLabel } from './composerPicks.js'
import { mw, rect, text } from './drawPrimitives.js'
import { useFolder, useNoFolder } from './folderInline.js'
import { hit, icon } from './hitRegions.js'
import { imgPlane } from './markdownParser.js'
import { DS } from './renderCore.js'
import { G } from './shared.js'
import { wall, wallOn } from './wallpaper.js'

const QUIET = '#75736d'
const short = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const sideW = (label) => mw(label, 12.5, 500) + 14
const switchW = (sides, button) => sides.reduce((a, [, label]) => a + sideW(label), 6) + (button ? 22 : 0)

/**
 * The shape a control sits in. Flat by default; `glass` fills it with a blurred crop of the current wallpaper, dimmed for the words, so the
 * composer switches look cut from the picture behind the bar. The bar itself stays opaque; only the pills carry the wallpaper glass.
 */
const shell = (x, y, w, glass) => {
  const bt = glass && wallOn() ? wall.blur?.[1] : null
  if (!bt?.image) return rect(x, y - 11, w, 22, '#252423', { r: 11 })
  rect(x - 1, y - 12, w + 2, 24, '#55524a', { r: 12 }) // the hairline rim the crop leaves around itself
  imgPlane({ tex: bt, w: bt.image.width, h: bt.image.height }, x, y - 11, w, 22, 11)
  rect(x, y - 11, w, 22, '#14120d', { r: 11, opacity: 0.52 }) // the frost: dims the colours enough for the labels
}

/** One switch with its sides [id, label, on, press], and maybe an icon button [id, icon, press] at its end. Returns where it ends. */
export function drawSwitch(x, y, sides, button = null, { glass = false } = {}) {
  const w = switchW(sides, button)
  shell(x, y, w, glass)
  let sx = x + 3
  for (const [id, label, on, press] of sides) {
    const wide = sideW(label)
    text(label, sx + wide / 2, y, {
      size: 12.5,
      weight: on ? 500 : 400,
      color: on ? DS.accent : H_(id) ? '#ffffff' : QUIET,
      align: 'c',
      nb: 1,
    })
    hit(sx, y - 13, wide, 26, id, press)
    sx += wide
  }
  if (button) {
    const [id, ic, press] = button
    icon(ic, sx + 9, y, 12, H_(id) ? '#ffffff' : QUIET, 1.3)
    hit(sx, y - 13, 24, 26, id, press)
  }
  return x + w
}

/** No folder, or the folder: pressing the folder in use, or the icon at any time, opens the computer's folder window. `id` starts its hit names, `room` is the width
 *  it may take (the folder's name is cut to fit, then only the side in use is shown), `right` puts its right end at x. Returns where it ends. */
export function drawFolderSwitch(x, y, id, room, right = false, glass = false) {
  const inFolder = !!folderNow(),
    name = inFolder ? folderLabel() : lastFolderLabel(),
    button = [`${id}pick`, 'folder', () => G.openFolderPicker()],
    make = (n) => [
      [`${id}nf`, 'No folder', !inFolder, () => inFolder && useNoFolder(true)],
      [`${id}f`, short(name, n), inFolder, useFolder],
    ]
  let n = 18,
    sides = make(n)
  while (n > 6 && switchW(sides, button) > room) sides = make(--n)
  if (switchW(sides, button) > room) sides = inFolder ? [make(12)[1]] : [[`${id}nf`, 'No folder', true, useFolder]]
  return drawSwitch(right ? x - switchW(sides, button) : x, y, sides, button, { glass })
}
