// The suggested replies under Zod's last message: press one and it is sent as your message.

import { H_ } from './appState.js'
import { mw, rect, text } from './drawPrimitives.js'
import { hit } from './hitRegions.js'
import { send } from './sendAndReply.js'
import { G, V } from './shared.js'

/** Returns the y of the last row of suggestions. */
export function drawFollow(follow, X, y0, gid) {
  let fx = X,
    fy = y0
  text('SUGGESTED', X, fy - 14, { size: 10.5, weight: 600, color: '#8c8a84' })
  fy += 12
  follow.forEach((f, i) => {
    const lab = f.label || f,
      w = mw(lab, 13) + 6,
      id = `${gid}f${i}`
    if (fx + w > X + V.TW && fx > X) {
      fx = X
      fy += 26
    }
    const hv = H_(id)
    text(lab, fx, fy, { size: 13, color: hv ? '#ffffff' : '#a9a7a1' })
    if (hv) rect(fx, fy + 9, w - 6, 1, '#ffffff', { opacity: 0.6 })
    hit(fx - 4, fy - 12, w + 8, 26, id, () => (f.run ? G.answer(f) : send(f)))
    fx += w + 22
  })
  return fy
}
