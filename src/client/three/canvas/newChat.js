import { st } from './appState.js'
import { I } from './hitRegions.js'
import { G } from './shared.js'

Object.assign(I, {
  pausev: (g) => {
    g.moveTo(7.5, 5.5)
    g.lineTo(7.5, 14.5)
    g.moveTo(12.5, 5.5)
    g.lineTo(12.5, 14.5)
  },
  bin: (g) => {
    g.moveTo(4.5, 6)
    g.lineTo(15.5, 6)
    g.moveTo(8, 6)
    g.lineTo(8, 4.2)
    g.lineTo(12, 4.2)
    g.lineTo(12, 6)
    g.moveTo(5.8, 6)
    g.lineTo(6.6, 16)
    g.lineTo(13.4, 16)
    g.lineTo(14.2, 6)
    g.moveTo(8.6, 9)
    g.lineTo(8.8, 13.5)
    g.moveTo(11.4, 9)
    g.lineTo(11.2, 13.5)
  },
})

export function newChat() {
  st.input = ''
  st.att = []
  st.edit = null
  st.searching = false
  st.search = ''
  G.goHome()
  st.kb = 'input'
  G.focusSink()
}
