// The braille loaders of the status teller: one small animation per phase, so a glance says what kind of work it is. Quiet on purpose (one to three cells, slow).
// Pure: frames and timing only, no drawing.

/** thinking: two dots circling · deciding: a bright cell scanning · tool: the classic spinner · writing: a soft equalizer wave · waiting for the person: a slow breath · failed, trying again: a turning bar */
export const FRAMES = {
  think: { ms: 110, f: ['⠃', '⠉', '⠘', '⠰', '⢠', '⣀', '⡄', '⠆'] },
  decide: { ms: 120, f: ['⣿⠒⠒', '⠒⣿⠒', '⠒⠒⣿', '⠒⣿⠒'] },
  tool: { ms: 80, f: ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'] },
  write: { ms: 110, f: ['⣀⣤⣶', '⣤⣶⣿', '⣶⣿⣶', '⣿⣶⣤', '⣶⣤⣀', '⣤⣀⣤'] },
  wait: { ms: 190, f: ['⠤', '⠶', '⠿', '⣿', '⠿', '⠶'] },
  fail: { ms: 130, f: ['⠴', '⠦', '⠖', '⠲'] },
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

/** The frame of a phase at a time (ms): { glyph, ms: how long it stays }. An unknown phase is the plain spinner. */
export function frameOf(phase, nowMs) {
  const set = FRAMES[phase] || FRAMES.tool
  return { glyph: set.f[Math.floor(nowMs / set.ms) % set.f.length], ms: set.ms }
}
