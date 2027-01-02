// The switches of the composer's bar, also used in the sidebar: one faint, flat shape with its sides in it, only the words of the side in use lit.

import { folderNow, H_ } from './appState.js'
import { folderLabel, lastFolderLabel } from './composerPicks.js'
import { mw, rect, text } from './drawPrimitives.js'
import { useFolder, useNoFolder } from './folderInline.js'
import { hit, icon } from './hitRegions.js'
import { DS } from './renderCore.js'
import { G } from './shared.js'

const QUIET = '#75736d'
const short = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const sideW = (label) => mw(label, 12.5, 500) + 14
const switchW = (sides, button) => sides.reduce((a, [, label]) => a + sideW(label), 6) + (button ? 22 : 0)

/** The flat shape a control of the bar sits in. */
const shell = (x, y, w) => rect(x, y - 11, w, 22, '#252423', { r: 11 })

/** One switch with its sides [id, label, on, press], and maybe an icon button [id, icon, press] at its end. Returns where it ends. */
export function drawSwitch(x, y, sides, button = null) {
  const w = switchW(sides, button)
  shell(x, y, w)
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
export function drawFolderSwitch(x, y, id, room, right = false) {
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
  return drawSwitch(right ? x - switchW(sides, button) : x, y, sides, button)
}
