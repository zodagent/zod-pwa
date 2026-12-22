import { expect, test } from 'bun:test'
import { DEFAULT_CHAT_TITLE, isDefaultTitle, titleFromPrompt } from '../../src/shared/text/chat-title.js'

test('a chat is named after what was asked, cut at a word, and "New chat" only shows before anything is said', () => {
  expect(titleFromPrompt('what is overdue')).toBe('what is overdue')
  expect(titleFromPrompt('')).toBe(DEFAULT_CHAT_TITLE)
  const t = titleFromPrompt('create a draft sales order for Contoso Ltd with two desk lamps and a standing desk please')
  expect(t.endsWith('...')).toBe(true)
  expect(t.length).toBeLessThanOrEqual(53)
  expect(titleFromPrompt('\n\n  first line\nsecond line')).toBe('first line')
  expect(['', 'New Run', 'New chat', 'new run'].every(isDefaultTitle)).toBe(true)
  expect(isDefaultTitle('Overdue orders')).toBe(false)
})

import { expect as e2, test as t2 } from 'bun:test'
import { titleFromPrompt as tfp } from '../../src/shared/text/chat-title.js'

t2('a question asked from the browser panel is titled by the question, not by the page it came with', () => {
  e2(tfp('[The page I am on: YouTube — https://www.youtube.com/]\n\nhello there')).toBe('hello there')
  e2(tfp('[The page I am on: A — http://a]\n[What I have selected: some text]\n\nwhat is this')).toBe('what is this')
  e2(tfp('[The page I am on: A — http://a]\n[The page text, cut to its start: 8:50 PM\nMain\n5]\n\nsummarise')).toBe(
    'summarise',
  )
})
