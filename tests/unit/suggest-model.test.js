import { expect, test } from 'bun:test'
import {
  columns,
  fileParts,
  fit,
  nextSel,
  partsOf,
  sgExtra,
  windowOff,
} from '../../src/client/three/canvas/suggestModel.js'

const m = (s) => String(s).length * 7 // a monospace measure: 7 px a letter

test('the window keeps the highlighted row in view and never runs past the end', () => {
  expect(windowOff(0, 3, 20)).toBe(0)
  expect(windowOff(0, 9, 20)).toBe(2) // the 10th row is the last of a window of 8
  expect(windowOff(5, 2, 20)).toBe(2)
  expect(windowOff(12, 19, 20)).toBe(12) // the end: 12..19
  expect(windowOff(0, 3, 5)).toBe(0) // a short list never scrolls
})

test('keys: the arrows wrap, a page moves a window, Home and End go to the ends', () => {
  expect(nextSel(0, 'ArrowUp', 5)).toBe(4)
  expect(nextSel(4, 'ArrowDown', 5)).toBe(0)
  expect(nextSel(2, 'PageDown', 30)).toBe(10)
  expect(nextSel(28, 'PageDown', 30)).toBe(29)
  expect(nextSel(3, 'PageUp', 30)).toBe(0)
  expect(nextSel(7, 'Home', 30)).toBe(0)
  expect(nextSel(7, 'End', 30)).toBe(29)
  expect(nextSel(3, 'x', 30)).toBe(3)
  expect(nextSel(0, 'ArrowDown', 0)).toBe(0)
})

test('a long text is cut to fit: the end gets an ellipsis, a file keeps its start and its extension', () => {
  expect(fit(m, 'short', 100)).toBe('short')
  expect(fit(m, 'a very long skill description here', 70)).toBe('a very lo…')
  const f = fit(m, '2007.10.16_EN_History_FuellessGenerator_External_Tesla_generator.pdf', 150, 'middle')
  expect(f.length * 7).toBeLessThanOrEqual(150)
  expect(f.startsWith('2007.10')).toBe(true)
  expect(f.endsWith('.pdf')).toBe(true)
  expect(f).toContain('…')
  expect(fit(m, 'x', 3)).toBe('')
})

test('a row is a name, a hint and a kind; a file is its name and where it is', () => {
  expect(fileParts('notes/2026/plan.md')).toEqual({ name: 'plan.md', dir: 'notes/2026' })
  expect(fileParts('plan.md')).toEqual({ name: 'plan.md', dir: '' })
  expect(partsOf({ k: 'cmd', a: '/compact', b: 'Summarise older messages' })).toEqual({
    name: '/compact',
    hint: 'Summarise older messages',
    kind: '',
  })
  expect(partsOf({ k: 'ment', a: '@plan', name: '@plan', hint: 'Turn a goal into steps.', kind: 'skill' })).toEqual({
    name: '@plan',
    hint: 'Turn a goal into steps.',
    kind: 'skill',
  })
  expect(partsOf({ k: 'pick', a: 'Auto', b: 'Runs without asking' })).toEqual({
    name: 'Auto',
    hint: 'Runs without asking',
    kind: '',
  })
})

test('the columns line up: names as wide as the longest (up to half), hints after, kinds at the right', () => {
  const rows = [
    { k: 'ment', a: '@plan', kind: 'skill', hint: 'x' },
    { k: 'ment', a: '@a-much-longer-name-than-the-rest-of-them-by-far', kind: 'agent', hint: 'y' },
  ]
  const c = columns(rows, 600, { name: m, kind: m })
  expect(c.nameW).toBe(300) // capped at half of the list
  expect(c.kindW).toBe(35)
  expect(c.hintX).toBe(318)
  expect(c.hintW).toBe(600 - 318 - 35 - 16)
  expect(columns([{ k: 'cmd', a: '/x', b: 'y' }], 600, { name: m, kind: m }).kindW).toBe(0)
  expect(sgExtra(0)).toBe(0)
  expect(sgExtra(8)).toBe(8 + 240 + 26)
})

test('a status line draws its own loader: its words must opt out of the automatic one', async () => {
  const src = await Bun.file('src/client/three/canvas/statusLive.js').text()
  const call = src.split('\n').find((l) => l.includes('const ww = text(words'))
  expect(call).toContain('nb: 1') // "Checking for updates…" is a Loading-style label: without nb it got a second spinner
})
