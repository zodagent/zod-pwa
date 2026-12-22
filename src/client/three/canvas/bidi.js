// ── Text direction: which way a piece of text reads, and where a position in it lies on the line ───────────────────────────────────────────────
// A paragraph reads right to left when its first letter that has a direction is Arabic, Hebrew, Persian, Urdu and so on (the Unicode rule).
// The browser's canvas puts the letters of a string in the right visual order once it is told the direction; a right-to-left paragraph is
// also laid against the right edge of its box, and its caret and selection count from there.

const RTL_CH = /[֐-ࣿיִ-﷿ﹰ-ﻼ\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u
const LTR_CH = /[A-Za-zÀ-ʯͰ-֏ऀ-῿Ⰰ-퟿豈-﬜Ａ-ｚ]/

/** true when `s` reads right to left (its first letter with a direction decides; no such letter: left to right) */
export function isRtl(s) {
  if (!s) return false
  const t = String(s)
  for (let i = 0; i < t.length; ) {
    const cp = t.codePointAt(i),
      ch = String.fromCodePoint(cp)
    if (RTL_CH.test(ch)) return true
    if (LTR_CH.test(ch)) return false
    i += ch.length
  }
  return false
}

/** the direction of a list of runs ({ t } or strings), by the first letter with a direction */
export const runsRtl = (list) => isRtl((list || []).map((p) => (typeof p === 'string' ? p : p.t || '')).join(''))

/** where the character at `col` of line `t` starts, in a box from `left` that is `w` wide: counted from the right for a right-to-left line */
export function xOfCol(t, col, left, w, rtl, measure) {
  const a = measure(t.slice(0, col))
  return rtl ? left + w - a : left + a
}

/** the character index nearest to `px` on line `t` (the inverse of xOfCol) */
export function colAtX(t, px, left, w, rtl, measure) {
  const total = measure(t),
    want = rtl ? left + w - px : px - left
  if (want <= 0) return 0
  if (want >= total) return t.length
  let lo = 0,
    hi = t.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (measure(t.slice(0, mid + 1)) < want) lo = mid + 1
    else hi = mid
  }
  const before = measure(t.slice(0, lo)),
    after = measure(t.slice(0, lo + 1))
  return want - before < after - want ? lo : Math.min(t.length, lo + 1)
}

/** Whether the whole window is mirrored (a right-to-left language): the layout is built as for left to right and drawn flipped, and the pointer is flipped back. */
export const MIR = { on: false }
/** the layout side a text goes to: a right-to-left text goes to the right in a normal window, and to the left (as drawn) in a mirrored one */
export const flip = (rtl) => !!rtl !== MIR.on
/** the pointer's x in layout terms (the window is drawn flipped when mirrored) */
export const cx = (e) => (MIR.on ? innerWidth - e.clientX : e.clientX)
/** the x of a box [x, x + w) as drawn: put at the other side of the window when it is mirrored */
export const mirX = (x, w) => (MIR.on ? innerWidth - x - w : x)
/** the x the page gets for a layout x (for events made by the keyboard navigation) */
export const px = (x) => (MIR.on ? innerWidth - x : x)

/** the page's language, for screen readers and the clipboard (the canvas lays itself out; the page's own direction stays as it is) */
export function setPageLanguage(code) {
  try {
    document.documentElement.lang = code || 'en'
  } catch (_e) {}
}

/** where a line of width `w` starts in a box from `left` to `right`: against the right edge when it reads right to left, else at `left` */
export const rtlX = (t, left, right, w) => (flip(isRtl(t)) ? right - w : left)
