// The braille loaders of the status teller: one effect per phase, so a glance says what kind of work it is. They are drawn by the shared engine (src/shared/braille-fx.js),
// dot by dot, as a single cell (the rows of cells belong to the splash screen only).
// Pure: which effect, how wide, how often to redraw; no drawing.
import { brailleFx } from '../../../shared/braille-fx.js'

/** Inside the app every loader is ONE braille cell. thinking: stars that twinkle · deciding: a line sweeping down and back · using a tool: a comet circling the edge · writing: two bars of an equalizer · waiting for the person: a slow dithered breath · failed, trying again: a torn line */
export const PHASES = {
  think: { fx: 'sparkle', n: 1, ms: 110 },
  decide: { fx: 'scan', n: 1, ms: 70 },
  tool: { fx: 'orbit', n: 1, ms: 70 },
  write: { fx: 'eq', n: 1, ms: 100 },
  wait: { fx: 'breathe', n: 1, ms: 85 },
  fail: { fx: 'tear', n: 1, ms: 100 },
}

/** Quiet inks (dark page): the System hues are taken from decisionRow at draw time for decide and write. */
export const PHASE_INK = {
  think: '#c9a64e',
  decide: '#a79fe0',
  tool: '#6fb08a',
  write: '#d1ac62',
  wait: '#e8b84a',
  fail: '#e5857d',
}

/** The loader of a phase at a time (ms): { glyph: the row of cells, ms: how long until it changes }. An unknown phase is the orbit. */
export function frameOf(phase, nowMs) {
  const p = PHASES[phase] || PHASES.tool
  return { glyph: brailleFx.render(p.fx, nowMs, p.n), ms: p.ms }
}
