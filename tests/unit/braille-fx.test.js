import { expect, test } from 'bun:test'
import { brailleFx } from '../../src/shared/braille-fx.js'

const isBraille = (s) => [...s].every((ch) => ch >= '⠀' && ch <= '⣿')

test('a cell is the eight dots as one character', () => {
  const on = (list) => brailleFx.cell((c, r) => list.some(([a, b]) => a === c && b === r))
  expect(on([])).toBe('⠀')
  expect(on([[0, 0]])).toBe('⠁') // dot 1
  expect(
    on([
      [0, 0],
      [0, 1],
      [0, 2],
      [1, 0],
      [1, 1],
      [1, 2],
      [0, 3],
      [1, 3],
    ]),
  ).toBe('⣿')
  expect(
    on([
      [0, 3],
      [1, 3],
    ]),
  ).toBe('⣀') // the bottom row
  expect(on([[1, 0]])).toBe('⠈') // dot 4
})

test('every effect draws a row of the width asked, in braille, and moves', () => {
  expect(brailleFx.names.length).toBeGreaterThanOrEqual(14)
  for (const name of brailleFx.names) {
    const seen = new Set()
    for (let ms = 0; ms < 6000; ms += 37) {
      const row = brailleFx.render(name, ms, 6)
      expect(row.length).toBe(6)
      expect(isBraille(row)).toBe(true)
      seen.add(row)
    }
    expect(seen.size).toBeGreaterThan(5) // not a still picture
    expect([...seen].some((r) => r !== '⠀'.repeat(6))).toBe(true) // and not blank
  }
})

test('it is deterministic: the same time is the same row, and an unknown effect is the orbit', () => {
  expect(brailleFx.render('rain', 1234, 8)).toBe(brailleFx.render('rain', 1234, 8))
  expect(brailleFx.render('nope', 500, 2)).toBe(brailleFx.render('orbit', 500, 2))
})

test('a progress bar fills, keeps a low track ahead of it, and shimmers', () => {
  const empty = brailleFx.bar(0, 0, 8)
  expect(empty).toBe('⣀'.repeat(8))
  const full = brailleFx.bar(1, 1000, 8)
  expect([...full].filter((ch) => ch === '⣿').length).toBeGreaterThanOrEqual(6) // full, but for the glint
  const half = brailleFx.bar(0.5, 100, 8)
  expect(half.slice(4)).toBe('⣀⣀⣀⣀') // the track ahead of it
  expect([...half.slice(0, 3)].every((ch) => ch !== '⣀')).toBe(true) // the filled part is not the track
  const glints = new Set()
  for (let ms = 0; ms < 3000; ms += 50) glints.add(brailleFx.bar(0.9, ms, 12))
  expect(glints.size).toBeGreaterThan(5) // the glint runs through the filled part
  // never goes backwards: more progress is never fewer lit dots at the same time
  const lit = (s) => [...s].reduce((t, ch) => t + (ch.charCodeAt(0) - 0x2800).toString(2).replace(/0/g, '').length, 0)
  expect(lit(brailleFx.bar(0.6, 0, 10))).toBeGreaterThan(lit(brailleFx.bar(0.3, 0, 10)))
})

const sample = (name, n = 1, to = 4000, step = 40) => {
  const out = []
  for (let ms = 0; ms < to; ms += step) out.push(brailleFx.render(name, ms, n))
  return out
}

test('inside the app a loader is ONE cell: every single-cell effect is one braille character that moves', () => {
  expect(brailleFx.cellNames.length).toBeGreaterThanOrEqual(14)
  for (const name of brailleFx.cellNames) {
    const frames = sample(name)
    for (const f of frames) {
      expect(f.length).toBe(1)
      expect(isBraille(f)).toBe(true)
      expect(f).not.toBe('⠀') // never an empty cell
    }
    expect(new Set(frames).size).toBeGreaterThanOrEqual(6) // moves through at least six pictures in four seconds
    expect(sample(name)).toEqual(frames) // deterministic
  }
})

test('every single-cell effect is its own animation: no two have the same frames', () => {
  const seen = new Map()
  for (const name of brailleFx.cellNames) {
    const key = sample(name, 1, 3000, 20).join('')
    expect(seen.has(key) ? `${name} = ${seen.get(key)}` : '').toBe('')
    seen.set(key, name)
  }
})

test('quiet: no cell effect flips most of its dots every frame at a strobing speed', () => {
  const dots = (ch) => (ch.charCodeAt(0) - 0x2800).toString(2).replace(/0/g, '').length
  for (const name of brailleFx.cellNames) {
    const frames = sample(name, 1, 4000, 20) // 50 samples per second
    let changes = 0
    for (let i = 1; i < frames.length; i++) if (frames[i] !== frames[i - 1]) changes++
    expect((changes / frames.length) * 50).toBeLessThanOrEqual(17) // at most about 16 pictures a second
    expect(Math.max(...frames.map(dots))).toBeGreaterThan(0)
  }
})

test('the splash keeps its rows: a row effect at n=20 is the same as it was, and a row is not a cell', () => {
  // these rows were taken from the splash as it was before the single-cell loaders existed
  expect(brailleFx.render('wave', 1234, 20)).toBe('⠋⠙⠦⣄⣠⠞⠉⠓⢦⣀⡤⠚⠉⠳⢄⣠⠴⠋⠙⠢')
  expect(brailleFx.render('helix', 1234, 6)).toBe('⢾⣉⠶⣉⠶⣏')
  expect(brailleFx.render('rain', 777, 20)).toBe('⢆⡘⢁⠛⡀⢀⠃⢡⠞⢀⠀⢁⡀⠃⢁⠎⣠⡈⠱⡀')
  expect(brailleFx.render('plasma', 500, 1)).toBe('⣿') // an effect with no cell design falls back to its row version
  for (const name of brailleFx.names) expect(brailleFx.render(name, 777, 20).length).toBe(20)
})
