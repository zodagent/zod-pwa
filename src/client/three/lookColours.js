// The colours of a look, worked out without the canvas: the app (canvas/renderCore.js) paints with this and the splash (gateLook.js, index.html) wears it, so both show the same theme.
// A look is a mode ('dark' | 'light') and, for a colour theme, its palette ({ mode, b1, b2, b3, content, primary, … }). Every colour in the code is written as the dark look has it.
const LIGHT = {
  '#1f1f1e': '#f6f5f1',
  '#1b1b1a': '#ebe9e3',
  '#232322': '#ffffff',
  '#222221': '#ffffff',
  '#262625': '#ffffff',
  '#252523': '#e4e2db',
  '#2d2c2a': '#dcdad2',
  '#2b2a28': '#e8e6df',
  '#1d1c1b': '#ebe9e3',
  '#2d2d2b': '#e2e0d9',
  '#2a2a28': '#e4e2db',
  '#313130': '#dcdad2',
  '#363634': '#dcdad2',
  '#33332f': '#e4e2db',
}

const hx = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]

export const toHex = (a) =>
  '#' +
  a
    .map((v) =>
      Math.round(Math.max(0, Math.min(255, v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')

export const mixHex = (a, b, t) => {
  const x = hx(a),
    y = hx(b)
  return toHex(x.map((v, i) => v + (y[i] - v) * t))
}

export function toHsl(c) {
  const [r, g, b] = hx(c).map((v) => v / 255),
    mx_ = Math.max(r, g, b),
    mn = Math.min(r, g, b),
    l = (mx_ + mn) / 2,
    d = mx_ - mn
  let h = 0,
    s = 0
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1))
    h = mx_ === r ? ((g - b) / d) % 6 : mx_ === g ? (b - r) / d + 2 : (r - g) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  return [h, s, l]
}

export function hslHex(h, s, l) {
  const k = (n) => (n + h / 30) % 12,
    a = s * Math.min(l, 1 - l),
    f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return toHex([f(0) * 255, f(8) * 255, f(4) * 255])
}

/** A colour of the dark look as it is in this mode. */
export function baseOf(c, mode) {
  if (mode === 'dark') return c
  if (LIGHT[c]) return LIGHT[c]
  const [h, s, l0] = toHsl(c)
  if (s < 0.28 && l0 > 0.015 && l0 < 0.985) return hslHex(h, s, 1 - l0)
  return c
}

const lum = (c) => {
  const [r, g, b] = hx(c).map((v) => (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** How far apart two colours are for reading: 1 (the same) to 21 (black on white). */
export const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** A colour as ink on a light page: its own hue, darkened until it reads (4.5 to 1). Greys are left alone: they are the quiet tones, picked by hand. */
export function lightInk(c, page) {
  const [h, s, l0] = toHsl(c)
  if (s < 0.28) return c
  let l = l0,
    v = c
  while (l > 0.05 && contrast(v, page) < 4.5) {
    l -= 0.01
    v = hslHex(h, s, l)
  }
  return v
}

/** A palette's greys, by lightness: [lightness, colour] from dark to light. */
export const stopsOf = (P, mode) =>
  mode === 'dark'
    ? [
        [0, P.b3],
        [0.1, P.b3],
        [0.13, P.b2],
        [0.17, P.b1],
        [0.5, mixHex(P.b1, P.content, 0.42)],
        [0.85, mixHex(P.b1, P.content, 0.9)],
        [1, P.content],
      ]
    : [
        [0, P.content],
        [0.3, mixHex(P.content, P.b1, 0.25)],
        [0.55, mixHex(P.content, P.b1, 0.55)],
        [0.84, P.b3],
        [0.9, P.b2],
        [0.96, P.b1],
        [1, P.b1],
      ]

/** The palette's own colour for a grey of lightness l. */
export function greyOf(S, l) {
  for (let i = 1; i < S.length; i++)
    if (l <= S[i][0]) return mixHex(S[i - 1][1], S[i][1], (l - S[i - 1][0]) / (S[i][0] - S[i - 1][0] || 1))
  return S[S.length - 1][1]
}

const LIGHT_ACCENT = '#b07d12' // the app's gold, darker: the splash writes its links in it, and the app's own is too pale to read on the light page

/** What the splash wears of a look, as the app paints it: { paper: the page, ink: the text, ac: the accent }. */
export function lookColours(mode, pal = null) {
  const m = pal?.mode || mode
  const grey = (c) => {
    const v = baseOf(c, m)
    return pal ? greyOf(stopsOf(pal, m), toHsl(v)[2]) : v
  }
  return {
    paper: grey('#1d1c1b'),
    ink: grey('#f4f2ec'),
    ac: pal ? pal.primary : m === 'light' ? LIGHT_ACCENT : '#e8b84a',
  }
}

/** What is kept for the splash of the next start (index.html reads it before anything is drawn). A look that follows the system keeps both of its
 * looks, so the splash is right too when the system changed while the page was closed. */
export function splashOf(theme, pal, systemMode) {
  if (pal || theme !== 'auto') return lookColours(theme, pal)
  return { ...lookColours(systemMode), auto: { light: lookColours('light'), dark: lookColours('dark') } }
}
