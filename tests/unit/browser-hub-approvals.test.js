import { describe, expect, test } from 'bun:test'
import { callTool, done, kinds, link, post, say, waitFor, world } from '../fixtures/hub-world.js'

describe('approvals', () => {
  test('clearing the notifications asks once, and says what it clears', async () => {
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
    expect(provider.bodies[1].messages.at(-1).content).toContain('cleared')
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
})
