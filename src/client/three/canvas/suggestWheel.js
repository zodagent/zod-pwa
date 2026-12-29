// Over the / or @ list (or a picker) the wheel walks its rows instead of scrolling the chat. Its own listener, ahead of the window's.
import { st } from './appState.js'
import { cv } from './inputAndLoop.js'
import { sgWheel } from './suggest.js'

cv.addEventListener(
  'wheel',
  (e) => {
    if (!String(st.hover || '').startsWith('sg')) return
    e.preventDefault()
    e.stopImmediatePropagation()
    sgWheel(e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY)
  },
  { passive: false, capture: true },
)
