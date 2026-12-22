// A quiet two-note tone when a new notification arrives (finished work, a routine that ran). Off with the "Sound effects" setting.
import { st } from './appState.js'

let ctx = null

function tone(c, freq, at, len) {
  const o = c.createOscillator(),
    g = c.createGain()
  o.type = 'sine'
  o.frequency.value = freq
  g.gain.setValueAtTime(0.0001, c.currentTime + at)
  g.gain.exponentialRampToValueAtTime(0.05, c.currentTime + at + 0.015)
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + at + len)
  o.connect(g).connect(c.destination)
  o.start(c.currentTime + at)
  o.stop(c.currentTime + at + len + 0.02)
}

function chime() {
  if (st.settings.sound === false) return
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)()
    if (ctx.state === 'suspended') void ctx.resume()
    tone(ctx, 880, 0, 0.16)
    tone(ctx, 1318, 0.09, 0.22)
  } catch (_e) {
    /* no audio here: the notification is still shown */
  }
}

/** one of the window's own sounds, asked for by a mode (a mode picks a name; it never sends audio). Off with the "Sound effects" setting. */
export function playModeSound(name) {
  if (st.settings.sound === false) return
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)()
    if (ctx.state === 'suspended') void ctx.resume()
    if (name === 'tick') tone(ctx, 660, 0, 0.07)
    else if (name === 'alert') {
      tone(ctx, 440, 0, 0.14)
      tone(ctx, 330, 0.16, 0.2)
    } else chime()
  } catch (_e) {
    /* no audio here */
  }
}

/** called with the list before and after a change: a notification that was not there before is a reason to chime */
export function chimeForNew(before, after) {
  const had = new Set((before || []).map((n) => n.id))
  if ((after || []).some((n) => !had.has(n.id) && n.unread)) chime()
}
