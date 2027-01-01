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
    // `mx` insets the box horizontally (the Settings fields ask for 10 px); the text keeps a fixed inner padding
    mx = o.mx || 0,
    bx = x + mx,
    bw = Math.max(44, w - mx * 2),
    H = 28,
    top = y - 6,
    // vertically center text in the 28px-tall box: baseline at top + 14
    my = top + 14
  // a key or password shows as dots; the eye at the right end shows it or hides it again (hidden every time the page opens)
  st.reveal ||= {}
  const shown = !!st.reveal[id],
    eye = o.secret ? 30 : 0
  // a slim, quiet box: a faint inset fill and a hairline border, gold only while it has the keyboard
  rect(bx, top, bw, H, foc ? '#26231b' : '#1e1d1b', {
    r: 9,
    stroke: foc ? '#e8b84a' : H_(id) ? '#56544d' : '#3d3c38',
    sw: foc ? 1.4 : 1,
  })
  if (foc || val)
    editText(val, bx + 12, my, {
      size: 13,
      color: '#f1efe9',
      active: foc,
      maxW: bw - 24 - eye,
      secret: !!o.secret && !shown,
    })
  else text(o.placeholder || 'Type here…', bx + 12, my, { size: 13, color: '#77756f', nb: 1 })
  hit(bx, top, bw - eye, H, id, () => focusField(obj, key), { kb: 'field', cur: 'text' })
  if (o.secret) {
    icon(shown ? 'eyeOff' : 'eye', bx + bw - 14, my - 1, 15, H_(`${id}e`) ? '#f1efe9' : '#8c8a84', 1.5)
    hit(bx + bw - 32, top, 32, H, `${id}e`, () => {
      st.reveal[id] = !shown
      dirty()
    })
  }
  return H
}
