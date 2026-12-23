import { expect, test } from 'bun:test'
import { secs } from '../../src/client/runtime/browser-hub/harness.js'
import { createZodTools } from '../../src/client/runtime/browser-hub/zod-tools.js'

test('times read as milliseconds under a second and seconds above', () => {
  expect(secs(460)).toBe('460 ms')
  expect(secs(3100)).toBe('3.1 s')
  expect(secs(42000)).toBe('42 s')
})

test('theme_make asks the window to make the theme, and says so when there is no window', async () => {
  const tool = createZodTools({ files: null })
  const sent = []
  expect(await tool('theme_make', { phrase: 'sea green' }, { ui: (a, p) => sent.push([a, p]) })).toEqual([
    true,
    expect.any(String),
  ])
  expect(sent).toEqual([['make_theme', { phrase: 'sea green' }]])
  expect((await tool('theme_make', { phrase: 'sea green' }, {}))[0]).toBe(false)
  expect((await tool('theme_make', { phrase: ' ' }, { ui: () => {} }))[0]).toBe(false)
})
