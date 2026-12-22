// ── The shapes Morph can turn into: emojis (any the system can draw) ─────────────────────────────────────────────
// A form is drawn once on a small canvas and turned into a signed distance field (a texture holding how far each point is from the shape's edge), which
// the jelly shader blends with his own body, so he flows into the shape, and out of it again. Emojis keep their own colours (a second texture).
// Each emoji says what it is for, and how it moves (the shader turns, bumps or pulses it by `anim`).
import * as THREE from 'three'

const SIZE = 96, // the form's canvas, in texels
  REACH = 12 // how far (in texels) the field is measured from the edge

/** Emojis with what they mean and how they move: pulse, bounce, spin, wiggle, flicker or float. */
export const EMOJIS = [
  { ch: '🎉', anim: 'bounce', says: 'done' },
  { ch: '🔔', anim: 'wiggle', says: 'notification' },
  { ch: '⚙️', anim: 'spin', says: 'working' },
  { ch: '🔍', anim: 'pulse', says: 'search' },
  { ch: '✅', anim: 'bounce', says: 'ok' },
  { ch: '⚠️', anim: 'flicker', says: 'warning' },
  { ch: '💡', anim: 'flicker', says: 'idea' },
  { ch: '❤️', anim: 'pulse', says: 'love' },
  { ch: '🔥', anim: 'flicker', says: 'hot' },
  { ch: '⭐', anim: 'spin', says: 'star' },
  { ch: '⏰', anim: 'wiggle', says: 'routine' },
  { ch: '✉️', anim: 'bounce', says: 'message' },
  { ch: '🚀', anim: 'float', says: 'start' },
  { ch: '🌙', anim: 'float', says: 'sleep' },
  { ch: '🤔', anim: 'wiggle', says: 'thinking' },
  { ch: '🎵', anim: 'bounce', says: 'music' },
  { ch: '☕', anim: 'float', says: 'break' },
  { ch: '👋', anim: 'wiggle', says: 'hello' },
  { ch: '📁', anim: 'pulse', says: 'folder' },
  { ch: '🔒', anim: 'pulse', says: 'lock' },
  { ch: '🌈', anim: 'float', says: 'happy' },
  { ch: '🧠', anim: 'pulse', says: 'agent' },
  { ch: '📌', anim: 'wiggle', says: 'pin' },
  { ch: '🎈', anim: 'float', says: 'play' },
  { ch: '🐞', anim: 'wiggle', says: 'bug' },
  { ch: '🔌', anim: 'pulse', says: 'connector' },
]

const cache = new Map()

/** The distance field of a mask: 0 inside to 1 outside, 0.5 on the edge, measured out to REACH texels. */
function field(mask) {
  const out = new Uint8Array(SIZE * SIZE * 4)
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const here = mask[y * SIZE + x]
      let best = REACH
      for (let dy = -REACH; dy <= REACH; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= SIZE) continue
        for (let dx = -REACH; dx <= REACH; dx++) {
          const xx = x + dx
          if (xx < 0 || xx >= SIZE || mask[yy * SIZE + xx] === here) continue
          const d = Math.hypot(dx, dy)
          if (d < best) best = d
        }
      }
      const v = Math.round(255 * (0.5 + (0.5 * (here ? -best : best)) / REACH)),
        row = SIZE - 1 - y // (the texture's rows run from the bottom)
      out[(row * SIZE + x) * 4] = v
      out[(row * SIZE + x) * 4 + 3] = 255
    }
  return out
}

// ── the 25 characters of the reference sheet: a bold silhouette each (drawn as a path on the form's canvas), a flat colour and a face ──
const C = SIZE / 2,
  trace = (g, pts) => {
    g.beginPath()
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    g.closePath()
  },
  star = (n, inner) => (g) => {
    const pts = []
    for (let i = 0; i < n * 2; i++) {
      const a = (i * Math.PI) / n - Math.PI / 2,
        r = i % 2 ? 37 * inner : 37
      pts.push([C + Math.cos(a) * r, C + Math.sin(a) * r])
    }
    trace(g, pts)
  },
  ngon =
    (n, rot = 0) =>
    (g) =>
      trace(
        g,
        Array.from({ length: n }, (_, i) => [
          C + Math.cos((i * 2 * Math.PI) / n - Math.PI / 2 + rot) * 37,
          C + Math.sin((i * 2 * Math.PI) / n - Math.PI / 2 + rot) * 37,
        ]),
      ),
  wave =
    (k, amp, r = 33) =>
    (g) =>
      trace(
        g,
        Array.from({ length: 96 }, (_, i) => {
          const a = (i / 96) * Math.PI * 2,
            rr = r * (1 + amp * Math.sin(k * a))
          return [C + Math.cos(a) * rr, C + Math.sin(a) * rr]
        }),
      ),
  poly = (pts) => (g) => trace(g, pts),
  circles = (list) => (g) => {
    g.beginPath()
    for (const [x, y, r] of list) {
      g.moveTo(x + r, y)
      g.arc(x, y, r, 0, Math.PI * 2)
    }
  }

const SHAPES = {
  c01: (g) => {
    g.beginPath()
    g.roundRect(14, 10, 68, 46, 20)
    g.roundRect(14, 40, 68, 46, 20)
  }, // two stacked lobes
  c02: circles([
    [48, 54, 30],
    [28, 28, 15],
    [68, 28, 15],
  ]), // a head with two round ears
  c03: ngon(8, Math.PI / 8),
  c04: poly([
    [12, 12],
    [84, 12],
    [84, 50],
    [56, 50],
    [56, 84],
    [12, 84],
  ]), // a square with a corner stepped out
  c05: (g) => {
    g.beginPath()
    g.moveTo(10, 12)
    g.lineTo(86, 12)
    g.quadraticCurveTo(60, 48, 86, 84)
    g.lineTo(10, 84)
    g.quadraticCurveTo(36, 48, 10, 12)
    g.closePath()
  }, // bowtie
  c06: wave(10, 0.07), // a scalloped cloud
  c07: ngon(7),
  c08: (g) => {
    g.beginPath()
    g.roundRect(22, 10, 52, 78, 24)
  }, // a tall arch
  c09: circles([
    [38, 42, 26],
    [64, 52, 24],
    [34, 62, 20],
    [58, 36, 18],
  ]), // a soft kidney
  c10: star(7, 0.62),
  c11: circles([
    [31, 31, 23],
    [65, 31, 23],
    [31, 65, 23],
    [65, 65, 23],
    [48, 48, 22],
  ]), // four lobes
  c12: wave(9, 0.11), // a spiky blob
  c13: (g) => {
    g.beginPath()
    g.moveTo(12, 12)
    g.lineTo(84, 12)
    g.lineTo(84, 84)
    g.lineTo(66, 84)
    g.lineTo(66, 62)
    g.quadraticCurveTo(48, 36, 30, 62)
    g.lineTo(30, 84)
    g.lineTo(12, 84)
    g.closePath()
  }, // a square with an arch cut out
  c14: poly(
    Array.from({ length: 14 }, (_, i) => [12 + (i * 72) / 13, i % 2 ? 22 : 12]).concat(
      Array.from({ length: 14 }, (_, i) => [84 - (i * 72) / 13, i % 2 ? 84 : 74]),
    ),
  ), // a zigzag rectangle
  c15: star(8, 0.72),
  c16: (g) => {
    g.beginPath()
    g.moveTo(12, 28)
    g.lineTo(26, 42)
    g.lineTo(36, 14)
    g.lineTo(48, 38)
    g.lineTo(60, 14)
    g.lineTo(70, 42)
    g.lineTo(84, 28)
    g.lineTo(84, 58)
    g.quadraticCurveTo(84, 86, 48, 86)
    g.quadraticCurveTo(12, 86, 12, 58)
    g.closePath()
  }, // a tulip
  c17: circles([
    [48, 28, 21],
    [27, 52, 21],
    [69, 52, 21],
    [48, 62, 24],
  ]), // a club
  c18: poly([
    [10, 10],
    [86, 10],
    [62, 42],
    [62, 54],
    [86, 86],
    [10, 86],
    [34, 54],
    [34, 42],
  ]), // an hourglass
  c19: ngon(4),
  c20: (g) => {
    g.beginPath()
    g.moveTo(48, 88)
    g.lineTo(88, 26)
    g.quadraticCurveTo(48, 6, 8, 26)
    g.closePath()
  }, // a fan
  c21: ngon(6),
  c22: wave(5, 0.13),
  c23: (g) => {
    g.beginPath()
    g.ellipse(48, 42, 29, 36, 0, 0, Math.PI * 2)
    g.moveTo(42, 74)
    g.lineTo(54, 74)
    g.lineTo(48, 90)
    g.closePath()
  }, // a balloon
  c24: poly([
    [48, 8],
    [70, 36],
    [60, 36],
    [80, 62],
    [64, 62],
    [88, 88],
    [8, 88],
    [32, 62],
    [16, 62],
    [36, 36],
    [26, 36],
  ]), // a pine
  c25: star(8, 0.6),
}

/** The characters: silhouette, colour, and a face (eyes: round, dots, happy, sleepy, lids, grumpy, wink, spiral, glasses; mouth: smile, frown, open, oh, flat, tongue, teeth). */
const GREEN = '#2f9e63',
  ORANGE = '#f59a0c',
  RED = '#e0522f',
  BLUE = '#1587c8',
  PURPLE = '#a67bf0',
  LILAC = '#f2cdf8'
export const CHARS = [
  ['c01', GREEN, 'lids', 'oh'],
  ['c02', RED, 'glasses', 'smile'],
  ['c03', BLUE, 'sleepy', 'open'],
  ['c04', ORANGE, 'round', 'smile'],
  ['c05', PURPLE, 'happy', 'tongue'],
  ['c06', LILAC, 'sleepy', 'frown'],
  ['c07', PURPLE, 'round', 'oh'],
  ['c08', ORANGE, 'round', 'flat'],
  ['c09', LILAC, 'wink', 'open'],
  ['c10', GREEN, 'round', 'smile'],
  ['c11', ORANGE, 'round', 'oh'],
  ['c12', GREEN, 'round', 'teeth'],
  ['c13', PURPLE, 'grumpy', 'oh'],
  ['c14', GREEN, 'spiral', 'oh'],
  ['c15', RED, 'round', 'smile'],
  ['c16', RED, 'round', 'smile'],
  ['c17', BLUE, 'round', 'oh'],
  ['c18', RED, 'round', 'flat'],
  ['c19', ORANGE, 'sleepy', 'oh'],
  ['c20', LILAC, 'glasses', 'smile'],
  ['c21', PURPLE, 'wink', 'open'],
  ['c22', ORANGE, 'round', 'smile'],
  ['c23', GREEN, 'dots', 'smile'],
  ['c24', LILAC, 'grumpy', 'frown'],
  ['c25', PURPLE, 'happy', 'open'],
].map(([shape, color, eyes, mouth], i) => ({
  shape,
  color,
  eyes,
  mouth,
  acc: [
    'partyHat',
    'shades',
    'halo',
    'sprout',
    'bow',
    'halo',
    'crown',
    'partyHat',
    'bow',
    'crown',
    'sprout',
    'partyHat',
    'shades',
    'halo',
    'crown',
    'sprout',
    'bow',
    'partyHat',
    'shades',
    'shades',
    'crown',
    'bow',
    'partyHat',
    'halo',
    'sprout',
  ][i], // what it wears
  half: 28, // how high its crown is (head px)
  // how it moves: each character has a style of its own (see motion() in morph.js)
  motion: [
    'squish',
    'thump',
    'roll',
    'hop',
    'swing',
    'float',
    'wobble',
    'stretch',
    'wiggle',
    'spin',
    'pulse',
    'shiver',
    'march',
    'wave',
    'burst',
    'sway',
    'bounce',
    'flip',
    'turn',
    'swing',
    'steps',
    'float',
    'hop',
    'shiver',
    'burst',
  ][i],
}))

// the parts a mash-up is made from: any colour, face, accessory and way of moving can go on any silhouette
export const PALETTE = [GREEN, ORANGE, RED, BLUE, PURPLE, LILAC]
export const EYES = ['round', 'dots', 'happy', 'sleepy', 'lids', 'grumpy', 'wink', 'spiral', 'glasses']
export const MOUTHS = ['smile', 'frown', 'open', 'oh', 'flat', 'tongue', 'teeth']
export const MOTIONS = [
  'squish',
  'thump',
  'roll',
  'hop',
  'swing',
  'float',
  'wobble',
  'stretch',
  'wiggle',
  'spin',
  'pulse',
  'shiver',
  'march',
  'wave',
  'burst',
  'sway',
  'bounce',
  'flip',
  'turn',
  'steps',
]

/** The textures of a form: { sdf (its shape as a distance field), col (its picture) }. A key is an emoji, or 'shape:name'. */
export function formTextures(key) {
  let f = cache.get(key)
  if (f) return f
  const c = document.createElement('canvas')
  c.width = c.height = SIZE
  const g = c.getContext('2d', { willReadFrequently: true })
  if (key.startsWith('shape:')) {
    SHAPES[key.slice(6)]?.(g)
    g.fillStyle = g.strokeStyle = '#fff'
    g.lineJoin = 'round'
    g.lineWidth = 9 // (rounds every corner)
    g.fill()
    g.stroke()
  } else {
    g.font = `${Math.round(SIZE * 0.78)}px "Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(key, SIZE / 2, SIZE / 2 + 3)
  }
  const px = g.getImageData(0, 0, SIZE, SIZE).data,
    mask = new Uint8Array(SIZE * SIZE)
  for (let i = 0; i < mask.length; i++) mask[i] = px[i * 4 + 3] > 110 ? 1 : 0
  const sdf = new THREE.DataTexture(field(mask), SIZE, SIZE, THREE.RGBAFormat)
  sdf.minFilter = sdf.magFilter = THREE.LinearFilter
  sdf.needsUpdate = true
  const col = new THREE.CanvasTexture(c)
  col.minFilter = col.magFilter = THREE.LinearFilter
  f = { sdf, col, size: SIZE, reach: REACH }
  cache.set(key, f)
  return f
}

/** Is this emoji one the system can really draw in colour (not an empty box, not a missing glyph)? */
const okCache = new Map()
function emojiOk(ch) {
  if (okCache.has(ch)) return okCache.get(ch)
  const c = document.createElement('canvas')
  c.width = c.height = 32
  const g = c.getContext('2d', { willReadFrequently: true })
  g.font = '26px "Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(ch, 16, 17)
  const d = g.getImageData(0, 0, 32, 32).data
  let colour = 0
  for (let i = 0; i < d.length; i += 4)
    if (d[i + 3] > 120 && Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 40) colour++
  const ok = colour > 24
  okCache.set(ch, ok)
  return ok
}

// the blocks of Unicode where emojis live
const BLOCKS = [
  [0x1f300, 0x1f5ff], // symbols and pictographs: weather, food, animals, objects
  [0x1f600, 0x1f64f], // faces
  [0x1f680, 0x1f6c5], // transport
  [0x1f90c, 0x1f9ff], // people, animals, food, objects
  [0x1fa70, 0x1faf8], // newer objects, animals and hands
  [0x2600, 0x26ff], // sun, stars, signs
  [0x2700, 0x27bf], // dingbats
]
const ANIMS = ['pulse', 'bounce', 'spin', 'wiggle', 'flicker', 'float']

/** Any emoji at all: a random one the system can draw in colour, with a way to move (by what it is). */
export function anyEmoji() {
  for (let n = 0; n < 40; n++) {
    const [a, b] = BLOCKS[Math.floor(Math.random() * BLOCKS.length)],
      cp = a + Math.floor(Math.random() * (b - a + 1)),
      ch = String.fromCodePoint(cp) + (cp < 0x1f000 ? '\uFE0F' : '')
    if (emojiOk(ch)) return { ch, anim: ANIMS[cp % ANIMS.length], says: 'any' }
  }
  return EMOJIS[0]
}
