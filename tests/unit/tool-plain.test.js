import { expect, test } from 'bun:test'
import { givenLine, resultText } from '../../src/client/three/canvas/toolPlainText.js'

test('what a step was given is one short line, leaving out what its sentence already says', () => {
  expect(
    givenLine(
      { op: 'new', task: 'list the files', folder: '~/Downloads' },
      'Started a chat “list the files” in ~/Downloads',
    ),
  ).toBe('')
  expect(givenLine({ folder: '~/Downloads', limit: 5, url: 'https://x.test/a' })).toBe(
    'folder ~/Downloads  ·  limit 5  ·  url https://x.test/a',
  )
  expect(givenLine({ op: 'list', tool: 'x', steps: [1], code: 'a', timeoutSec: 3 })).toBe('timeout sec 3')
  expect(givenLine(null)).toBe('')
})

test('what came back is a message if there is one, else a few facts, else the text', () => {
  expect(resultText('', { error: 'Chrome is not connected' })).toBe('Chrome is not connected')
  expect(resultText('', { ok: true, count: 14, path: '~/Downloads' })).toBe('ok  ·  count 14  ·  path ~/Downloads')
  expect(resultText('', { ok: false })).toBe('not ok')
  expect(resultText('', { tabs: [1, 2, 3] })).toBe('3 tabs')
  expect(resultText('plain words', null)).toBe('plain words')
  expect(resultText('(done)', null)).toBe('Done')
  expect(resultText('', null)).toBe('Done')
})
