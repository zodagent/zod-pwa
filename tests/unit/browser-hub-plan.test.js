import { describe, expect, test } from 'bun:test'
import { callTool, done, kinds, link, post, say, world } from '../fixtures/hub-world.js'

describe('the plan checklist in a real run (daemon-routed)', () => {
  test('plan_update is offered from daemon and tool calls are routed through', async () => {
    const { hub, events, provider } = world({
      turns: [
        [callTool('p1', 'plan_update', { op: 'set', steps: 'Look at the tabs\nSummarise them\nSave a note' })],
        [say('Done.')],
      ],
    })
    await link(hub)
    await post(hub, '/api/chat', { runId: 'pl1', prompt: 'look at my tabs, summarise them and save a note' })
    await done(hub)
    expect(provider.bodies[0].tools.some((t) => t.function.name === 'plan_update')).toBe(true)
    expect(kinds(events)).toContain('tool_start')
    expect(kinds(events)).toContain('tool_end')
  })

  test('plan_update tool call is routed and errors are returned to the model', async () => {
    const { hub, events, provider } = world({
      turns: [[callTool('p3', 'plan_update', { op: 'done', step: 5 })], [say('ok')]],
    })
    await link(hub)
    await post(hub, '/api/chat', { runId: 'pl2', prompt: 'go' })
    await done(hub)
    expect(kinds(events)).toContain('tool_end')
    expect(typeof provider.bodies[1].messages.at(-1).content).toBe('string')
  })

  test('a background agent has no plan_update', async () => {
    const { SUB_BLOCKED } = await import('../../src/client/runtime/browser-hub/tool-sets.js')
    expect(SUB_BLOCKED.has('plan_update')).toBe(true)
  })
})
