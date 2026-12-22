// ── "Copied": the button that was pressed turns into a tick for a moment ─────────────────────────────────────────────────────────────
// copyText() (chatActions.js) notes which control was pressed (the region the pointer released on); every copy button asks justCopied(its id)
// while it is drawn and shows a tick (and "Copied") instead of the copy icon, then goes back by itself.
import { dirty, st } from './appState.js'

const SHOWN_MS = 1800
export const COPIED_GREEN = '#4ec27a'

/** Remember that the control `id` just copied something. */
export function noteCopied(id) {
  st.copied = { id: id || '', t: performance.now() }
  dirty()
}

/** Whether the control `id` copied something a moment ago. Keeps the screen drawing until the tick has gone. */
export function justCopied(id) {
  const c = st.copied
  if (!c || !id || c.id !== id) return false
  if (performance.now() - c.t > SHOWN_MS) return false
  dirty()
  return true
}
