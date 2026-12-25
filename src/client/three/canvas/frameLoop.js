import { st } from './appState.js'
import { depthBusy, renderDepth, updateDepth } from './depth.js'
import { brailleTick, build, spinner, stepRuler, stepScroll } from './inputAndLoop.js'
import { drawFocusRing } from './keyNav.js'
import { followLanguage } from './language.js'
import { updateWall } from './markdownParser.js'
import { conf } from './overlays.js'
import { GLOWT, stepAnim } from './renderCore.js'
import { V } from './shared.js'
import { ATS, LCUR } from './themes.js'
import { stepVideoWall, wall } from './wallpaper.js'

/** What the frame loop remembers from one frame to the next. @type {{ lc?: number, rt?: number, z?: number }} */
const FS = {}

function frame(now) {
  if (now - V.lastT < 14.5) {
    requestAnimationFrame(frame)
    return
  }
  V.lastT = now /* cap at ~60 fps on 120/144 Hz screens */
  const dt = Math.min(0.033, (now - V.last) / 1000)
  V.last = now
  V.fAcc += dt
  V.fN++
  if (V.fAcc > 0.5) {
    st.fps = V.fN / V.fAcc
    V.fAcc = 0
    V.fN = 0
  }
  GLOWT.value = ((now / 1000) * 0.12) % 1
  if (stepAnim(dt)) st.dirty = true
  if (st.rip.length) st.dirty = true
  if (stepRuler(dt)) st.dirty = true
  if (stepScroll(dt)) st.dirty = true
  const wasDirty = st.dirty
  if (st.dirty) {
    const t0 = performance.now()
    build()
    st._bt = performance.now() - t0
    st._bn = (st._bn || 0) + 1
  }
  updateDepth(dt)
  updateWall(dt)
  brailleTick()
  drawFocusRing()
  stepVideoWall(now)
  followLanguage() // a right-to-left language mirrors the whole window
  /* render on demand: only draw when something can look different; otherwise the canvas keeps the last frame.
     A 500 ms heartbeat guards against any animation this list does not know about. */
  let lcSig = 0
  for (let i = 0; i < 6; i++) {
    const c = LCUR[i]
    lcSig += c.cx + c.cy + c.rx + c.ry
  }
  const lcMoving = Math.abs(lcSig - FS.lc) > 0.01 || FS.lc === undefined
  FS.lc = lcSig
  const needR =
    wasDirty ||
    lcMoving ||
    st.dirty ||
    st.vid ||
    conf.live ||
    st.busy ||
    st.stream ||
    V.GLOWN > 0 ||
    wall.mix < 1 ||
    (st.rlHov || 0) > 0.005 ||
    st.rip.length ||
    spinner.visible ||
    wall.parMv ||
    depthBusy() ||
    Object.keys(ATS).length > 0 ||
    !FS.z ||
    now - (FS.rt || 0) > 500
  if (needR) {
    FS.rt = now
    V.renderer.clear()
    renderDepth(V.renderer)
    if (!FS.z) {
      FS.z = 1
      const bz = document.getElementById('zboot')
      if (bz) {
        // the one splash stays up for 4 seconds from the start of the page, then fades
        setTimeout(
          () => {
            bz.style.opacity = '0'
            setTimeout(() => bz.remove(), 450)
          },
          Math.max(0, 4000 - performance.now()),
        )
      }
    }
  }
  requestAnimationFrame(frame)
}

requestAnimationFrame(frame)
