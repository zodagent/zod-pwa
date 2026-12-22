import { expect, test } from 'bun:test'
import { settled } from '../../src/shared/stream-md.js'

test('a list marker that has only half arrived is held back, a whole one is drawn', () => {
  expect(settled('Steps:\n-')).toBe('Steps:\n')
  expect(settled('Steps:\n- ')).toBe('Steps:\n')
  expect(settled('Steps:\n- one')).toBe('Steps:\n- one')
  expect(settled('Steps:\n1')).toBe('Steps:\n')
  expect(settled('Steps:\n1.')).toBe('Steps:\n')
  expect(settled('Steps:\n1. one\n2)')).toBe('Steps:\n1. one\n')
  expect(settled('  -')).toBe('')
})

test('a heading or a quote that has only started is held back too', () => {
  expect(settled('Intro\n##')).toBe('Intro\n')
  expect(settled('Intro\n>')).toBe('Intro\n')
  expect(settled('Intro\n## Title')).toBe('Intro\n## Title')
})

test('emphasis and code marks with nothing after them yet are held back; words and finished text are not', () => {
  expect(settled('this is **')).toBe('this is ')
  expect(settled('this is `')).toBe('this is ')
  expect(settled('this is **bold**')).toBe('this is bold') // the closing ** is held a moment, so the opening one is not shown as stars
  expect(settled('this is **bold** and **ne')).toBe('this is **bold** and ne')
  expect(settled('use `ls` and `gre')).toBe('use `ls` and gre')
  expect(settled('```js\nconst a = `x')).toBe('```js\nconst a = `x') // inside a code block nothing is touched
  expect(settled('plain words')).toBe('plain words')
  expect(settled('')).toBe('')
  expect(settled(null)).toBe('')
})
