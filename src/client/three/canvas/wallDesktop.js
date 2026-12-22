// Where the wallpaper shows: in the app only (the default), as the picture behind the whole desktop, or both. The app half is the picture the
// app already draws (wallOn() in wallpaper.js hides it when the choice is "Desktop"); this is the desktop half, which asks the server to put the
// same picture file on the computer's own desktop (desktop/desktop-wallpaper.js). It is done again whenever a new wallpaper is picked.

import { dirty, st } from './appState.js'
import { toast } from './chatActions.js'
import { G, V } from './shared.js'
import { wall } from './wallpaper.js'

export const WALL_TARGETS = [
  ['app', 'App'],
  ['desktop', 'Desktop'],
  ['both', 'Both'],
]

const post = (path, body) =>
  fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(
    (r) => r.json(),
  )

// by default a picture is the app's wallpaper only: the desktop one is chosen on its own, per picture (setDesktopPicture)
export const wallTarget = () =>
  WALL_TARGETS.some(([k]) => k === st.settings.wallTarget) ? st.settings.wallTarget : 'app'
const onDesktop = () => wallTarget() !== 'app'

/** put the wallpaper that is showing on the computer's desktop; says in plain words what happened */
async function sendToDesktop(quiet, picked) {
  let url = picked || wall.url
  if (st.vid || !url || url.startsWith('data:') || url.startsWith('blob:')) {
    if (!quiet) toast('The desktop needs a still picture: pick one from the wallpapers', null, 'danger')
    return false
  }
  try {
    if (/^https?:/.test(url) && !/^https?:\/\/(127\.0\.0\.1|localhost)/.test(url))
      url = (await post('/api/wallpaper/cache', { url })).url || url
    const r = await post('/api/wallpaper/desktop', { url })
    if (!r?.ok) throw new Error(r?.error || 'It did not work')
    if (!quiet) toast('Desktop picture set')
    return true
  } catch (e) {
    toast(String(e?.message || e), null, 'danger')
    return false
  }
}

/** one picture, as the computer's desktop picture only: the app keeps the wallpaper it has (the pill "Set as desktop" under a picture) */
export async function setDesktopPicture(url) {
  const ok = await sendToDesktop(false, url)
  if (ok) {
    st.settings.wallDesktopUrl = url
    V.persist()
    dirty()
  }
  return ok
}

/** the choice in Settings: where the picture shows. Choosing Desktop or Both sets the desktop picture now. */
export function setWallTarget(v) {
  st.settings.wallTarget = WALL_TARGETS.some(([k]) => k === v) ? v : 'both'
  V.persist()
  dirty()
  if (onDesktop()) sendToDesktop(false)
}

Object.assign(G, { desktopWall: (quiet) => !quiet && onDesktop() && sendToDesktop(true) })
