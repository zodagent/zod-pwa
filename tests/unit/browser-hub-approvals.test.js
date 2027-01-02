import { describe, expect, test } from 'bun:test'
import { stepBy } from '../../src/client/runtime/browser-hub/provider.js'
import { fromMarkdown } from '../../src/shared/chat-markdown.js'
import { callTool, done, kinds, link, post, say, waitFor, world } from '../fixtures/hub-world.js'

describe('approvals', () => {
  test('clearing the notifications asks once, and routes the tool call', async () => {
    const { hub, events, provider } = world({
      turns: [[callTool('n1', 'notifications_manage', { op: 'clear' })], [say('cleared')]],
    })
    await link(hub)
    await post(hub, '/api/notifications/op', { op: 'add', item: { title: 'one' } })
    await post(hub, '/api/notifications/op', { op: 'add', item: { title: 'two' } })
    await post(hub, '/api/chat', { runId: 'n1', prompt: 'clean them' })
    await waitFor(() => events.some((e) => e.event.kind === 'confirm'))
    const ask = events.find((e) => e.event.kind === 'confirm').event
    expect(ask.text).toContain('notifications manage: clear all')
    await post(hub, '/api/confirm', { id: ask.id, ok: true })
    await done(hub)
    expect(events.filter((e) => e.event.kind === 'confirm')).toHaveLength(1) // not once in the gate and again in the tool
    // tool is daemon-routed now (zod tools moved to daemon); result comes from the linked daemon mock
    expect(typeof provider.bodies[1].messages.at(-1).content).toBe('string')
  })

  test('an approval nobody answers counts as a no after the wait, and the run goes on', async () => {
    globalThis.__zodApprovalMs = 30
    try {
      const { hub, daemon, events, provider } = world({
        turns: [[callTool('t1', 'shell_run', { command: 'ls' })], [say('I did not run it')]],
      })
      await link(hub)
      await post(hub, '/api/chat', { runId: 't1', prompt: 'list it' })
      await done(hub)
      expect(daemon.calls.length).toBe(0)
      expect(kinds(events)).toContain('confirm_resolved')
      expect(events.find((e) => e.event.kind === 'confirm_resolved').event.ok).toBe(false)
      expect(provider.bodies[1].messages.at(-1).content).toBe('Error: the person did not allow it')
    } finally {
      delete globalThis.__zodApprovalMs
    }
  })

  test('a tool call says which model made it, apart from its arguments, and keeps it in the chat file', async () => {
    const { hub, events } = world({ turns: [[callTool('b1', 'notifications_manage', { op: 'list' })], [say('none')]] })
    await link(hub)
    await post(hub, '/api/chat', { runId: 'by1', prompt: 'check the bell' })
    await done(hub)
    const row = events.find((e) => e.event.kind === 'tool_start' && e.event.run.name === 'notifications_manage').event
      .run
    expect(row.by).toEqual({ wrote: 'm1' }) // no decision model: the chat model chose and wrote it
    expect(row.args).toEqual({ op: 'list' }) // the models are not in what the person reads
    const chat = fromMarkdown((await hub.handle('GET', '/api/files/chats/by1.md')).text)
    expect(chat.messages.at(-1).toolRuns.find((t) => t.name === 'notifications_manage').by).toEqual({ wrote: 'm1' })
  })
})

test('with a decision model it chose the step and the chat model wrote the call', () => {
  expect(stepBy({ decision: 'typesafe/jev-1.16', chat: 'deepseek/deepseek-v4.1-flash-1214' }, { model: 'x' })).toEqual({
    chose: 'typesafe/jev-1.16',
    wrote: 'deepseek/deepseek-v4.1-flash-1214',
  })
  expect(stepBy(undefined, { model: 'm1' })).toEqual({ wrote: 'm1' })
  expect(stepBy(undefined, undefined)).toEqual({ wrote: '' })
})
