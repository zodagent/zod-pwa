// A line to type on, right where it is asked: the words appear on the line itself (with the caret, selection and Enter) and not in the message box. Used by
// the forms Jev builds, the settings that take text (a key shows as dots), and the searches. `obj[key]` holds the text, so the caller reads it as it is typed;
// Enter takes it (obj.onEnter, if the caller set one; otherwise the line is simply left).

import { dirty, H_, st } from './appState.js'
import { editText } from './caret.js'
import { rect, text } from './drawPrimitives.js'
import { hit, icon } from './hitRegions.js'
import { G } from './shared.js'

const isFocused = (obj, key) => st.kb === 'field' && st.field?.obj === obj && st.field.key === key

/** Gives the keyboard to this line. */
function focusField(obj, key) {
  st.kb = 'field'
  st.field = { obj, key }
  G.focusSink?.()
  dirty()
}

/** The line, at (x, y) top-left and `w` wide. `o`: { placeholder, secret }. Returns its height. */
export function inlineField(x, y, w, obj, key, id, o = {}) {
  if (typeof obj.onEnter !== 'function')
    Object.defineProperty(obj, 'onEnter', {
      value() {
        st.kb = null
        dirty()
      },
      enumerable: false,
      configurable: true,
    })
  const foc = isFocused(obj, key),
    val = String(obj[key] ?? ''),
    my = y + 11
  // a key or password shows as dots; the eye at the right end shows it or hides it again (hidden every time the page opens)
  st.reveal ||= {}
  const shown = !!st.reveal[id],
    eye = o.secret ? 26 : 0
  if (foc || val)
    editText(val, x + 2, my, {
      size: 13,
      color: '#e3e1db',
      active: foc,
      maxW: w - 8 - eye,
      secret: !!o.secret && !shown,
    })
  else text(o.placeholder || 'Type here…', x + 2, my, { size: 13, color: '#6f6d68', nb: 1 })
  rect(x, y + 22, w, foc ? 2 : 1, foc ? '#e8b84a' : H_(id) ? '#77756f' : '#3a3936')
  hit(x, y, w - eye, 28, id, () => focusField(obj, key), { kb: 'field', cur: 'text' })
  if (o.secret) {
    icon(shown ? 'eyeOff' : 'eye', x + w - 12, my, 15, H_(`${id}e`) ? '#f1efe9' : '#8c8a84', 1.5)
    hit(x + w - 24, y, 24, 28, `${id}e`, () => {
      st.reveal[id] = !shown
      dirty()
    })
  }
  return 30
}
