// Turning a wallpaper's pixels into the colours a theme is made of. The old path asked the decision model to name the colours and then invented a
// mood from those words, which often had little to do with the picture. This reads the pixels directly: the accents are the picture's own vivid
// hue families (well separated), and the page/panel colours are the picture's shadows (dark mode) or highlights (light mode), only faintly tinted,
// so the app feels like the picture instead of a random palette. The model path still uses paletteFromHues for phrases it invents.

import { COLOURS } from '../../../shared/colour-names.js'
import { hslHex, toHex, toHsl } from '../lookColours.js'

const HUE_BINS = 36 // 10° a bin

/** Turn h2 and h3 away from h1 (and each other) so the three accents are plainly three. */
export function spreadHues(h1, h2_, h3_) {
  const away = (h, from, min) => {
    const d = ((h - from + 540) % 360) - 180
    return Math.abs(d) >= min ? h : (from + (d < 0 ? -min : min) + 360) % 360
  }
  const b = away(h2_, h1, 40)
  return [h1, b, away(away(h3_, h1, 40), b, 40)]
}

/**
 * The seven theme colours (plus the problem/warning/done/information tones) from three accent hues and a mood. `bgH` is the hue the page and panel
 * colours are tinted with: for a wallpaper theme it comes from the picture's shadows or highlights, which can differ from the main accent hue.
 */
export function paletteFromHues(h1, h2_, h3_, light, vivid, tint, bgH = h1) {
  const [, h2, h3] = spreadHues(h1, h2_, h3_)
  // the problem, warning, done and information colours are the usual hues turned a fifth toward the main colour
  const turn = (h, t) => (h + (((((t - h) % 360) + 540) % 360) - 180) * 0.2 + 360) % 360
  const sem = (h, l) => hslHex(turn(h, h1), Math.min(0.9, vivid * 0.95), l)
  const extras = light
    ? { danger: sem(4, 0.46), warning: sem(38, 0.44), success: sem(145, 0.36), info: sem(212, 0.46) }
    : { danger: sem(4, 0.64), warning: sem(40, 0.62), success: sem(145, 0.58), info: sem(212, 0.66) }
  return light
    ? {
        mode: 'light',
        b1: hslHex(bgH, tint * 0.8, 0.965),
        b2: hslHex(bgH, tint * 0.85, 0.925),
        b3: hslHex(bgH, tint * 0.9, 0.87),
        content: hslHex(bgH, tint, 0.14),
        primary: hslHex(h1, vivid, 0.46),
        secondary: hslHex(h2, vivid * 0.9, 0.46),
        accent: hslHex(h3, vivid * 0.9, 0.44),
        ...extras,
      }
    : {
        mode: 'dark',
        b1: hslHex(bgH, tint * 1.15, 0.085),
        b2: hslHex(bgH, tint * 1.15, 0.12),
        b3: hslHex(bgH, tint * 1.15, 0.16),
        content: hslHex(bgH, tint * 0.6, 0.9),
        primary: hslHex(h1, vivid, 0.62),
        secondary: hslHex(h2, vivid * 0.9, 0.64),
        accent: hslHex(h3, vivid * 0.9, 0.62),
        ...extras,
      }
}

const circ = (a, b) => {
  const d = Math.abs(a - b) % 360
  return d > 180 ? 360 - d : d
}

/** One pass over the pixels: the nearest named-colour shares, the mean, the shadow/highlight means and the weighted hue wheel. */
function accumulate(data, count, near) {
  const share = {}
  const bins = Array.from({ length: HUE_BINS }, () => ({ w: 0, sw: 0 }))
  const a = { R: 0, G: 0, B: 0, dR: 0, dG: 0, dB: 0, dN: 0, lR: 0, lG: 0, lB: 0, lN: 0, colorW: 0 }
  for (let i = 0; i < count * 4; i += 4) {
    const pr = data[i],
      pg = data[i + 1],
      pb = data[i + 2]
    let best = 0,
      bd = 1e9
    for (let k = 0; k < near.length; k++) {
      const dd = (near[k][1] - pr) ** 2 + (near[k][2] - pg) ** 2 + (near[k][3] - pb) ** 2
      if (dd < bd) {
        bd = dd
        best = k
      }
    }
    share[near[best][0]] = (share[near[best][0]] || 0) + 1
    const [h, s, l] = toHsl(toHex([pr, pg, pb]))
    a.R += pr
    a.G += pg
    a.B += pb
    if (l < 0.33) {
      a.dR += pr
      a.dG += pg
      a.dB += pb
      a.dN++
    } else if (l > 0.66) {
      a.lR += pr
      a.lG += pg
      a.lB += pb
      a.lN++
    }
    // colourful, mid-tone pixels carry the hue; near-black, near-white and grey carry almost none
    const w = s * (0.3 + 0.7 * (1 - Math.abs(2 * l - 1)))
    if (s > 0.12 && w > 0.02) {
      const b = bins[Math.min(HUE_BINS - 1, Math.floor(h / 10))]
      b.w += w
      b.sw += s * w
      a.colorW += w
    }
  }
  return { share, bins, ...a }
}

/** The three accent hues: the strongest well-separated families on the smoothed wheel, with the picture's own saturation. */
function pickFamilies(bins, colorW) {
  const smooth = bins.map((b, i) => {
    const prev = bins[(i - 1 + HUE_BINS) % HUE_BINS].w,
      next = bins[(i + 1) % HUE_BINS].w
    return (prev + 2 * b.w + next) / 4
  })
  const order = smooth.map((w, i) => ({ w, i })).sort((x, y) => y.w - x.w)
  /** @type {{ h: number, s: number, w: number }[]} */
  const picked = []
  for (const { i, w } of order) {
    if (w <= 0 || picked.length >= 3) break
    const h = i * 10 + 5
    if (picked.every((p) => circ(p.h, h) >= 30)) picked.push({ h, s: bins[i].sw / bins[i].w, w })
  }
  // a picture with no strong hue (black and white, paper, fog) keeps Zod's warm gold as its one accent family
  if (!picked.length || picked[0].w <= colorW / HUE_BINS) return { h1: 43, h2: 85, h3: 1, vivid: 0.62 }
  const sat = picked.reduce((sum, p) => sum + p.s, 0) / picked.length
  return {
    h1: picked[0].h,
    h2: picked[1]?.h ?? picked[0].h + 42,
    h3: picked[2]?.h ?? picked[0].h - 42,
    vivid: Math.max(0.5, Math.min(0.88, sat * 1.18)),
  }
}

/**
 * The colour read of raw RGBA pixels (a downscaled wallpaper): `shares` are the nearest named colours for the model's words, and `dark`/`light`
 * are two complete palettes from the picture's own hues. Pure: no canvas, so it is unit-testable.
 */
export function extractColours(data, count) {
  /** @type {[string, number, number, number][]} */
  const near = COLOURS.map(([name, hex]) => [
    name,
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ])
  const a = accumulate(data, count, near)
  const meanHex = toHex([a.R / count, a.G / count, a.B / count])
  const [, ms] = toHsl(meanHex)
  const darkHex = a.dN > count * 0.06 ? toHex([a.dR / a.dN, a.dG / a.dN, a.dB / a.dN]) : meanHex
  const lightHex = a.lN > count * 0.06 ? toHex([a.lR / a.lN, a.lG / a.lN, a.lB / a.lN]) : meanHex
  const [dh] = toHsl(darkHex)
  const [lh] = toHsl(lightHex)
  const { h1, h2, h3, vivid } = pickFamilies(a.bins, a.colorW)
  // the page tint follows the picture's own colourfulness, kept low so text stays readable
  const tint = Math.max(0.05, Math.min(0.24, ms * 0.85))
  const shares = Object.entries(a.share)
    .map(([name, c]) => ({ name, p: c / count }))
    .sort((x, y) => y.p - x.p)
    .slice(0, 8)
  return {
    shares,
    dark: paletteFromHues(h1, h2, h3, false, vivid, tint, dh),
    light: paletteFromHues(h1, h2, h3, true, vivid, tint, lh),
  }
}

/** Read a (usually tiny, already downscaled) wallpaper canvas and turn it into palettes. */
export function paletteFromCanvas(cv) {
  let src = cv
  if (cv.width * cv.height > 24000) {
    const w = 128,
      h = Math.max(8, Math.round((128 * cv.height) / cv.width))
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    c.getContext('2d').drawImage(cv, 0, 0, w, h)
    src = c
  }
  const g = src.getContext('2d', { willReadFrequently: true })
  const d = g.getImageData(0, 0, src.width, src.height).data
  return extractColours(d, src.width * src.height)
}
