// The model's thinking reaches the chat: the window keeps it on the reply as it arrives, and a saved chat keeps it.
import { expect, test } from 'bun:test'
import { applyEvent } from '../../src/client/three/zodLive.js'
import { fromMarkdown, toMarkdown } from '../../src/shared/chat-markdown.js'

test('thinking events collect on the reply being written, in order, and are capped', () => {
  const list = []
  const live = new Map()
  applyEvent(list, live, { kind: 'msg_start', runId: 'r', msg: { mid: 'm1' } })
  applyEvent(list, live, { kind: 'thinking', runId: 'r', mid: 'm1', text: 'First, the facts.' })
  applyEvent(list, live, { kind: 'thinking', runId: 'r', mid: 'm1', text: 'Then the check.' })
  expect(list[0].thought).toBe('First, the facts. Then the check.')
  applyEvent(list, live, { kind: 'thinking', runId: 'r', mid: 'm1', text: 'x'.repeat(25000) })
  expect(list[0].thought.length).toBe(20000)
})

test('a saved chat keeps the thought with its reply', () => {
  const run = {
    id: 'c',
    title: 'T',
    type: 'direct',
    createdAt: 1,
    messages: [{ role: 'assistant', text: 'Done.', mid: 'a1', thought: 'I checked it.' }],
  }
  expect(fromMarkdown(toMarkdown(run)).messages[0].thought).toBe('I checked it.')
})
