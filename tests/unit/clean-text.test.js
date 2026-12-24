import { expect, test } from 'bun:test'
import { cleaner } from '../../src/client/runtime/browser-hub/clean-text.js'

const run = (chunks) => {
  const c = cleaner()
  return chunks.map((x) => c.push(x)).join('') + c.flush()
}

test('a tool call written as text is cut off, even when the tag arrives in pieces', () => {
  expect(run(['The chat was deleted.<tool_call>chat_manage {...}'])).toBe('The chat was deleted.')
  expect(run(['Done. <to', 'ol_ca', 'll>junk'])).toBe('Done. ')
  expect(run(['<tool_call>only junk'])).toBe('')
})

test('ordinary text and other angle brackets are kept whole', () => {
  expect(run(['a < b and <b>bold</b>'])).toBe('a < b and <b>bold</b>')
  expect(run(['x <', 'y'])).toBe('x <y')
  expect(run(['ends with <'])).toBe('ends with <')
})
