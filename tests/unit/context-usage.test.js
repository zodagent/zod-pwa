import { expect, test } from 'bun:test'
import { createBrowserHub } from '../../src/client/runtime/browser-hub/index.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'
import { contextParts } from '../../src/client/three/zodLiveMap.js'
import { fromMarkdown } from '../../src/shared/chat-markdown.js'
import { SETTING_KEYS } from '../../src/shared/settings-keys.js'
import { PROVIDER, post, say, sse, world } from '../fixtures/hub-world.js'

const setup = () => {
  const secrets = {}
  const hub = createBrowserHub({
    files: createFileStore(memoryAdapter()),
    secrets,
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(init.body)
      return body.stream === false
        ? Response.json({ choices: [{ message: { content: 'A summary of the earlier part of this chat.' } }] })
        : sse([say('An answer'), '[DONE]'])
    },
  })
  return hub
}

const settle = async (hub) => {
  for (let i = 0; i < 100 && hub.runner.running().length; i++) await new Promise((r) => setTimeout(r, 10))
}

test('a chat run reports the context it sent and keeps it in the chat file', async () => {
  const { hub, events } = world({ turns: [[say('Hello there')]] })
  await post(hub, '/api/state', {
    settings: { llmBaseUrl: PROVIDER, llmModel: 'm1', llmApiKey: 'k-key-key-key-key' },
  })
  expect((await post(hub, '/api/chat', { runId: 'c1', prompt: 'Say hello please' })).json.ok).toBe(true)
  await settle(hub)

  const usage = events.filter((e) => e.event.kind === 'usage').map((e) => e.event)
  expect(usage.length).toBe(1)
  expect(usage[0].runId).toBe('c1')
  expect(usage[0].used).toBeGreaterThan(500) // the prompt and the tool definitions alone
  expect(usage[0].window).toBe(128000)

  const run = fromMarkdown((await hub.handle('GET', '/api/files/chats/c1.md')).text)
  expect(run.context).toBe(usage[0].used)
  const meter = contextParts(run.messages, [], usage[0].window, run.context)
  expect(meter.used).toBe(usage[0].used)
  expect(meter.pct).toBeGreaterThan(0)
})

test('/flow/llm/window measures the prompt and the tool list, and compact reports its token counts', async () => {
  const hub = setup()
  await post(hub, '/api/state', {
    settings: { llmBaseUrl: PROVIDER, llmModel: 'm1', llmApiKey: 'k-key-key-key-key' },
  })
  const win = (await hub.handle('GET', '/flow/llm/window')).json
  expect(win.window).toBe(128000)
  expect(win.prompt).toBeGreaterThan(100)
  expect(win.tools).toBeGreaterThan(100)

  for (const prompt of ['One', 'Two', 'Three', 'Four', 'Five', 'Six'].map((w) => `${w} ${'x'.repeat(2000)}`)) {
    expect((await post(hub, '/api/chat', { runId: 'c2', prompt })).json.ok).toBe(true)
    await settle(hub)
  }
  const before = fromMarkdown((await hub.handle('GET', '/api/files/chats/c2.md')).text)
  expect(before.context).toBeGreaterThan(0)
  const j = (await post(hub, '/api/compact', { runId: 'c2' })).json
  expect(j.ok, JSON.stringify(j)).toBe(true)
  expect(j.before).toBeGreaterThan(j.after)
  expect(j.freed).toBe(j.before - j.after)
  expect(j.tail).toBe(4)
  const after = fromMarkdown((await hub.handle('GET', '/api/files/chats/c2.md')).text)
  expect(after.context).toBe(j.after)
})

test("contextWindow can be 0, meaning the model's own window", () => {
  expect(SETTING_KEYS.contextWindow.min).toBe(0)
})
