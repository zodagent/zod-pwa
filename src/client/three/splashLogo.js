// The ZOD mark and lettering on the boot splash: the same artwork and the same morphing loop as the app's own logo (modals.js logoWord),
// drawn as an SVG so it moves before the canvas exists. index.html calls window.__zlogo(splash) each time a splash is made.
import { markPathD, runMarkLoop } from './logoMorph.js'
import { WORD_D } from './logoPaths.js'

window.__zlogo = (z) => {
  const host = z.querySelector('.zl')
  if (!host || host.firstChild) return
  host.innerHTML = `<svg viewBox="0 0 458 174.3693" aria-hidden="true"><g transform="translate(-459.6068 -144.6228)"><path class="zlm" fill-rule="evenodd" transform="matrix(0.47687 0 0 0.47687 413.8273 109.8124)"/><path class="zlw" d="${WORD_D}" transform="matrix(2.379774 0 0 2.379774 640 157.647842)"/></g></svg>`
  const mark = host.querySelector('.zlm')
  let loop = null
  loop = runMarkLoop(
    ({ outerPts, innerPts }) => {
      if (!z.isConnected) return loop?.stop()
      mark.setAttribute('d', markPathD(outerPts, innerPts))
    },
    { reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches, active: () => z.isConnected },
  )
}
const z = document.getElementById('zboot')
if (z) window.__zlogo(z)
