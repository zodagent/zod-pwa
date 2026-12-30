// Log out, in the window's bottom right corner: a notch bitten into the wallpaper's corner with the icon in it, like the plug and the bell in the top right corner.
// This browser forgets the daemon (the daemon, its chats and its keys stay); the setup screen asks to log in again.
import { H_, st } from './appState.js'
import { LIVE } from './chatActions.js'
import { mw, text } from './drawPrimitives.js'
import { btn } from './modals.js'
import { V } from './shared.js'

const SIZE = 44

/** The corner's notch box [x, y, w, h] for the wallpaper's carve (it runs 40 past the window's edge so only the inner corner curves), or null where there is no room or no daemon. */
export function cornerBox() {
  if (!LIVE || V.INS.w < 640 || V.INS.h < 300) return null
  const r = V.INS.x + V.INS.w
  const b = V.INS.y + V.INS.h
  return [r - SIZE, b - SIZE, SIZE + 40, SIZE + 40]
}

export function drawCornerLogout() {
  const box = cornerBox()
  st.notches[6] = box
  if (!box) return
  const x = box[0] + SIZE / 2 + 2
  const y = box[1] + SIZE / 2 + 2
  const id = 'cornerlogout'
  if (H_(id)) {
    const w = mw('Log out', 12.5, 500)
    text('Log out', x - 18 - w, y, { size: 12.5, weight: 500, color: '#f1efe9', nb: 1 })
  }
  btn(id, 'exitdoor', x, y, 18, async () => {
    await fetch('/api/daemon/unlink', { method: 'POST' }).catch(() => {})
    location.reload()
  })
}
