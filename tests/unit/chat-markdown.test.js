import { expect, test } from 'bun:test'
import { fromMarkdown, toMarkdown } from '../../src/shared/chat-markdown.js'

test('the models that made a tool call are kept on its line and read back, apart from its arguments', () => {
  const md = toMarkdown({
    id: 'x',
    title: 't',
    messages: [
      {
        role: 'assistant',
        text: 'done',
        toolRuns: [
          {
            id: 'a1',
            name: 'chat_manage',
            status: 'success',
            args: { op: 'list' },
            result: 'ok',
            at: 0,
            by: { chose: 'typesafe/jev-1.16', wrote: 'deepseek/deepseek-v4.1-flash-1214' },
          },
          { id: 'a2', name: 'zod_status', status: 'success', by: { wrote: 'm 1' } },
          { id: 'a3', name: 'zod_status', status: 'success' },
        ],
      },
    ],
  })
  const runs = fromMarkdown(md).messages[0].toolRuns
  expect(runs[0].by).toEqual({ chose: 'typesafe/jev-1.16', wrote: 'deepseek/deepseek-v4.1-flash-1214' })
  expect(runs[0].args).toEqual({ op: 'list' })
  expect(runs[0].result).toBe('ok')
  expect(runs[1].by).toEqual({ wrote: 'm 1' })
  expect(runs[2].by).toBeUndefined() // an older chat: no tag
})
