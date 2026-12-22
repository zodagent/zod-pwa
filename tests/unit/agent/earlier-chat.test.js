import { expect, test } from 'bun:test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const { piFolder } = await import('../../../src/server/core/data-root.js')
const { earlierChat } = await import('../../../src/server/agent/earlier-chat.js')

test('a chat file with turns gives the model its earlier part, without the new message', () => {
  mkdirSync(join(piFolder(), 'chats'), { recursive: true })
  writeFileSync(
    join(piFolder(), 'chats', 'old-one.md'),
    '# Old\n\n- id: old-one\n- created: 2026-01-01T00:00:00.000Z\n- kind: direct\n\n## user\n\nwhat is 2+2\n\n## assistant\n\nfour\n\n## user\n\nand doubled?\n',
  )
  const text = earlierChat('old-one', 'and doubled?')
  expect(text).toContain('Person: what is 2+2')
  expect(text).toContain('You: four')
  expect(text).not.toContain('doubled')
  expect(earlierChat('no-such-chat', 'hi')).toBe('')
})

test('what the app said (a notice) and an empty reply are never given to the model as its own words', async () => {
  const { toMarkdown } = await import('../../../src/shared/chat-markdown.js')
  const run = {
    id: 'with-notice',
    title: 'T',
    type: 'direct',
    createdAt: 1,
    messages: [
      { role: 'user', text: 'hello' },
      {
        role: 'assistant',
        text: 'No model is linked: add an OpenRouter API key in Settings.',
        mid: 'notice-123',
        senderId: 'assistant',
      },
      { role: 'assistant', text: '', mid: 'a1' }, // the model returned nothing
      { role: 'user', text: 'hello again' },
    ],
  }
  writeFileSync(join(piFolder(), 'chats', 'with-notice.md'), toMarkdown(run))
  const text = earlierChat('with-notice', 'hello again')
  expect(text).toContain('Person: hello')
  expect(text).not.toContain('No model is linked')
  expect(text).not.toContain('You:')
  expect(readFileSync(join(piFolder(), 'chats', 'with-notice.md'), 'utf8')).not.toContain('"mid":"a1"')
})
