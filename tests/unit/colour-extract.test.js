import { expect, test } from 'bun:test'
import { extractColours } from '../../src/client/three/canvas/colourExtract.js'

const HEX = /^#[0-9a-f]{6}$/i
const KEYS = ['b1', 'b2', 'b3', 'content', 'primary', 'secondary', 'accent']

/** A tiny RGBA image: `fill` for most pixels, with a fifth each of dark and light tints so the page colours have shadows and highlights. */
function image(fill, dark, light, n = 400) {
  const data = new Uint8ClampedArray(n * 4)
  for (let i = 0; i < n; i++) {
    const c = i < n * 0.6 ? fill : i < n * 0.8 ? dark : light
    data[i * 4] = c[0]
    data[i * 4 + 1] = c[1]
    data[i * 4 + 2] = c[2]
    data[i * 4 + 3] = 255
  }
  return { data, n }
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const lum = (hex) => {
  const [r, g, b] = rgb(hex).map((v) => v / 255)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

test('a teal picture makes a teal main colour, not an unrelated one', () => {
  const { data, n } = image([20, 180, 170], [8, 44, 46], [202, 240, 234])
  const p = extractColours(data, n)
  for (const mode of ['dark', 'light']) {
    expect(p[mode].mode).toBe(mode)
    for (const k of KEYS) expect(p[mode][k]).toMatch(HEX)
  }
  const [r, g, b] = rgb(p.dark.primary)
  expect(g).toBeGreaterThan(170)
  expect(b).toBeGreaterThan(170)
  expect(r).toBeLessThan(150)
  // the dark page is deeper than the light page
  expect(lum(p.dark.b1)).toBeLessThan(lum(p.light.b1))
  // the named shares still describe the picture for the model
  expect(p.shares.reduce((a, s) => a + s.p, 0)).toBeGreaterThan(0.9)
})

test('a blue picture makes a blue main colour', () => {
  const { data, n } = image([40, 110, 220], [10, 24, 60], [205, 222, 250])
  const p = extractColours(data, n)
  const [r, , b] = rgb(p.light.primary)
  expect(b).toBeGreaterThan(150)
  expect(b).toBeGreaterThan(r + 40)
})

test('a colourless grey picture stays a valid neutral theme with the warm fallback accent', () => {
  const { data, n } = image([128, 128, 128], [40, 40, 40], [220, 220, 220])
  const p = extractColours(data, n)
  for (const k of KEYS) {
    expect(p.dark[k]).toMatch(HEX)
    expect(p.light[k]).toMatch(HEX)
  }
  // the fallback accent is Zod's warm gold (red clearly above blue), not a random saturated hue
  const [r, , b] = rgb(p.dark.primary)
  expect(r).toBeGreaterThan(b + 30)
})
