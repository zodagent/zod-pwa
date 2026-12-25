import { expect, test } from 'bun:test'
import { fitHead, fitTail } from '../../src/client/three/canvas/thoughtFit.js'

const h = (s) => s.split('\n').length * 10 // ten pixels a line
const text = ['**Plan**\nstep one\nstep two', 'second block', 'third\nblock\nhere', 'fourth block'].join('\n\n')

test('the head keeps whole blocks and says whether there is more', () => {
  expect(fitHead(text, 1000, h)).toEqual({ src: text, cut: false })
  const part = fitHead(text, 80, h) // blocks of 3, 1, 3, 1 lines (+ blank lines): 3 + 1 + blank lines fit
  expect(part.cut).toBe(true)
  expect(text.startsWith(part.src)).toBe(true)
  expect(h(part.src)).toBeLessThanOrEqual(80)
  expect(part.src.endsWith('second block') || part.src.endsWith('step two')).toBe(true) // never cut inside a block
  expect(fitHead('only one very long block\na\nb\nc\nd', 20, h).cut).toBe(false) // a single block taller than the limit is kept whole
})

test('the tail keeps the last blocks, and the last lines of a block that is too tall', () => {
  expect(fitTail(text, 1000, h)).toBe(text)
  const t = fitTail(text, 50, h)
  expect(text.endsWith(t)).toBe(true)
  expect(h(t)).toBeLessThanOrEqual(50)
  expect(fitTail('a\nb\nc\nd\ne\nf', 30, h)).toBe('d\ne\nf')
})
