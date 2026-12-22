// How fast a streamed reply is shown: a constant three times an average reader's speed, however fast the model sends it. A reply that arrives
// slower than this is shown as it arrives (there is nothing waiting); one that arrives faster waits in a buffer and is let out at this pace.
// Pure: no window, no clock.

/** An adult reads about 238 words a minute (silent reading of non-fiction); a word with its space is about 6 characters. */
const READING_WPM = 238
const CHARS_PER_WORD = 6
const SPEED_FACTOR = 3

/** Characters a second: reading speed times three (about 71). */
export const STREAM_CPS = (READING_WPM * CHARS_PER_WORD * SPEED_FACTOR) / 60

/**
 * One frame of the reveal. `acc` is the fraction of a letter carried over from the frames before, `dt` the seconds since the last frame
 * (capped by the caller). Returns how many whole characters to show now and the new carry, so the pace is exact however the frames fall.
 * @returns {{ n: number, acc: number }}
 */
export function paceStep(acc, dt, cps = STREAM_CPS) {
  const total = (acc || 0) + cps * Math.max(0, dt)
  const n = Math.floor(total)
  return { n, acc: total - n }
}
