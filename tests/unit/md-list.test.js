import { expect, test } from 'bun:test'
import { isListLine, listAt } from '../../src/client/three/canvas/mdList.js'

const plain = (s) => s // the item's text stands in for its styled runs

test('a flat list keeps its items at level 0, bullets and numbers each as they were written', () => {
  const r = listAt(['- a', '- b', '', '- c'], 0, plain)
  expect(r.block).toEqual({ t: 'ul', items: ['a', 'b'], lv: [0, 0], kinds: ['ul', 'ul'] })
  expect(r.next).toBe(2) // a blank line ends the list
  expect(listAt(['1. a', '2) b'], 0, plain).block.kinds).toEqual(['ol', 'ol'])
})

test('a more indented item is one level deeper, and going back out returns to the level it matches', () => {
  const src = [
    '- First',
    '  - second a',
    '  - second b',
    '    1. third',
    '- First again',
    '  1. numbered under it',
    '1. then a number at the top',
  ]
  const { block } = listAt(src, 0, plain)
  expect(block.lv).toEqual([0, 1, 1, 2, 0, 1, 0])
  expect(block.kinds).toEqual(['ul', 'ul', 'ul', 'ol', 'ul', 'ol', 'ol'])
  expect(block.items[3]).toBe('third')
  expect(listAt(['\t- tab nested'], 0, plain).block.lv).toEqual([0]) // the first item is the outermost whatever its indent
  expect(listAt(['- a', '\t- b'], 0, plain).block.lv).toEqual([0, 1]) // a tab counts as four spaces
})

test('only list lines are list lines', () => {
  for (const l of ['- x', '  * y', '• z', '1. a', '10) b']) expect(isListLine(l)).toBe(true)
  for (const l of ['-x', 'text', '> - quoted', '1.x', '']) expect(isListLine(l)).toBe(false)
})

test('the layout gives each item its indent, its own number among siblings, and a smaller, fainter bullet when nested', async () => {
  const { listLayout } = await import('../../src/client/three/canvas/mdList.js')
  const { block } = listAt(['1. a', '   - x', '2. b', '   1. y', '   2. z', '3. c'], 0, plain)
  const lay = listLayout(block)
  expect(lay.map((l) => l.ind)).toEqual([0, 24, 0, 24, 24, 0])
  expect(lay.filter((l) => l.ordered).map((l) => l.n)).toEqual([1, 2, 1, 2, 3]) // 1. 2. | y=1 z=2 | 3.
  expect(lay[1]).toMatchObject({ ordered: false, dotR: 2, dotColor: '#8c8a84' })
  expect(lay[0].dotR).toBe(2.4)
})
