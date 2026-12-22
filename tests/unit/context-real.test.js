import { expect, test } from 'bun:test'
import { contextParts } from '../../src/client/three/zodLiveMap.js'
import { fromMarkdown, toMarkdown } from '../../src/shared/chat-markdown.js'

test('the context the provider reports is kept in the chat file and is the panel total', () => {
  const run = fromMarkdown(
    toMarkdown({ id: 'c1', title: 'T', type: 'direct', createdAt: 1, context: 12345, messages: [] }),
  )
  expect(run.context).toBe(12345)
  const msgs = [{ t: 'x'.repeat(400), tools: [{ args: {}, result: 'y'.repeat(400) }] }]
  const c = contextParts(msgs, [], 100000, 12345)
  expect(c.used).toBe(12345)
  expect(c.rows.reduce((a, r) => a + r.tokens, 0)).toBe(12345)
  expect(c.free).toBe(100000 - 12345)
})
