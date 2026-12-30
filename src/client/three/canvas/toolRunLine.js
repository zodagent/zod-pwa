// The headline of a long run, before its details.

import { mw, text } from './drawPrimitives.js'
import { toolFailed } from './toolPanel.js'

/** How a reply stands, at the right of its header: the word "failed" when a step failed, and nothing otherwise (a reply that is working says so once, in its own status line and the rows' loaders, never again here).
 *  Returns the room it took, so the model's name can sit next to it. */
export function replyStatus(m, right, y) {
  if (!(m.tools || []).some(toolFailed)) return 0
  text('failed', right, y, { size: 11.5, color: '#e5857d', align: 'r' })
  return mw('failed', 11.5) + 12
}
