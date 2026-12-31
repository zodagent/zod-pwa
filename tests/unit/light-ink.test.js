import { expect, test } from 'bun:test'
import { sayWords } from '../../src/client/three/canvas/sayWords.js'
import { contrast, lightInk } from '../../src/client/three/lookColours.js'

test('a colour reads as ink on the light page, and a grey is left alone', () => {
  for (const c of ['#e8b84a', '#8fb0ea', '#4ec27a', '#e5534b', '#c084fc'])
    expect(contrast(lightInk(c, '#ebe9e3'), '#ebe9e3')).toBeGreaterThanOrEqual(4.5)
  expect(lightInk('#8c8a84', '#ebe9e3')).toBe('#8c8a84')
})

test('a preview shows the words of a message, never the blocks Zod draws', () => {
  expect(sayWords('```zod-steps\n{"steps":["Read"]}\n```\n\nHere is **the plan**.\n\n```zod-home\n{}\n```')).toBe(
    'Here is the plan.',
  )
  expect(sayWords('```zod-steps\n{"id":1}\n```')).toBe('')
  expect(sayWords('## Files\n\n| a | b |\n|---|---|\n| 1 | 2 |')).toBe('Files a b 1 2')
  expect(sayWords(undefined)).toBe('')
})
