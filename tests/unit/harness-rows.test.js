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

import { gateScores, scoreText } from '../../src/client/runtime/browser-hub/decide.js'

test('scores read as a line: step choices best first, then the yes/no judgments; the gate as safe, risk, on task', () => {
  const answers = {
    next: { type: 'choice', choice: 'fs_list', probabilities: { answer: 0.04, fs_list: 0.94, web_search: 0.02 } },
    stuck: { type: 'noul', noul: 0.01 },
    needs_memory: { type: 'noul', noul: 0.2 },
  }
  expect(scoreText(answers)).toBe('fs_list 94% · answer 4% · web_search 2% | stuck 1% · needs memory 20%')
  expect(
    gateScores({
      safe: { type: 'noul', noul: 0.97 },
      risk: { type: 'choice', choice: 'low', probabilities: { low: 0.9 } },
      on_task: { type: 'noul', noul: 0.95 },
    }),
  ).toBe('safe 97% · risk low 90% · on task 95%')
})

import { SETTINGS } from '../../src/client/runtime/browser-hub/zod-tools.js'

test('light and dark also drop a custom colour theme, or it would keep its own colours', () => {
  for (const k of ['theme-dark', 'theme-light', 'theme-auto']) expect(SETTINGS[k].colorTheme).toBe('default')
  expect(SETTINGS['theme-dark'].appearance).toBe('dark')
})
