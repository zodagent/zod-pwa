import { describe, expect, test } from 'bun:test'
import { chatsFromState } from '../../src/client/three/zodLiveMap.js'
import { fromMarkdown } from '../../src/shared/chat-markdown.js'
import { callTool, done, kinds, link, post, say, world } from '../fixtures/hub-world.js'

describe('the plan checklist in a real run', () => {
  test('plan_update: the window is told at every change, and the reply keeps the plan', async () => {
    const { hub, events, provider } = world({
      turns: [
        [callTool('p1', 'plan_update', { op: 'set', steps: 'Look at the tabs\nSummarise them\nSave a note' })],
        [callTool('p2', 'plan_update', { op: 'done', step: 1 })],
        [say('Done.')],
      ],
    })
    await link(hub)
    await post(hub, '/api/chat', { runId: 'pl1', prompt: 'look at my tabs, summarise them and save a note' })
    await done(hub)
    expect(provider.bodies[0].tools.some((t) => t.function.name === 'plan_update')).toBe(true)
    const plans = events
      .filter((e) => e.event.kind === 'plan')
      .map((e) => e.event.plan.steps.map((s) => s.state).join(','))
    expect(plans).toEqual(['doing,todo,todo', 'done,doing,todo'])
    expect(provider.bodies[1].messages.at(-1).content).toBe('0 of 3 done; now: step 1, Look at the tabs') // the model is told where the plan stands
    expect(provider.bodies[2].messages.at(-1).content).toBe('1 of 3 done; now: step 2, Summarise them')
    const chat = fromMarkdown((await hub.handle('GET', '/api/files/chats/pl1.md')).text)
    const reply = chat.messages.at(-1)
    expect(reply.plan.steps.map((s) => s.state)).toEqual(['done', 'doing', 'todo'])
    // and a reloaded window gets it back on the reply
    const msgs = chatsFromState({ runs: [chat] }).msgs.pl1
    expect(msgs.at(-1).plan.steps).toHaveLength(3)
  })

  test('plan_update needs no approval, and a refused call says why and sends nothing', async () => {
    const { hub, events, provider } = world({
      turns: [[callTool('p3', 'plan_update', { op: 'done', step: 5 })], [say('ok')]],
    })
    await link(hub)
    await post(hub, '/api/chat', { runId: 'pl2', prompt: 'go' })
    await done(hub)
    expect(kinds(events)).not.toContain('confirm') // it only changes a list the person watches
    expect(kinds(events)).not.toContain('plan')
    expect(provider.bodies[1].messages.at(-1).content).toContain('Error: done needs the number of a step')
  })

  test('a background agent has no plan_update', async () => {
    const { SUB_BLOCKED } = await import('../../src/client/runtime/browser-hub/tool-sets.js')
    expect(SUB_BLOCKED.has('plan_update')).toBe(true)
  })
})
