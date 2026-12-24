import { describe, expect, test } from 'bun:test'
import { recoveryOf, together } from '../../src/client/runtime/browser-hub/parts.js'
import { reopen, schedule } from '../../src/client/runtime/browser-hub/planner.js'

const node = (task, after = [], extra = {}) => ({ task, after, ...extra })
const judging = (answers) => ({ judge: async (q) => Object.fromEntries(Object.keys(q).map((k) => [k, answers(k)])) })

describe("scheduling and recovery are the decision model's calls, run by the runtime", () => {
  test('a dependency cycle is reported and broken', async () => {
    const nodes = [node('a', [1]), node('b', [0])]
    const cycles = []
    await schedule(nodes, async () => ({ ok: true, text: 'x' }), { onCycle: (n) => cycles.push(n.task) })
    expect(cycles.length).toBe(1)
    expect(nodes.every((n) => n.state === 'done' || n.state === 'skipped')).toBe(true)
  })
  test('only the parts the decision model allows go together; the rest follow', async () => {
    const nodes = [node('a'), node('b'), node('c')]
    const order = []
    await schedule(
      nodes,
      async (n) => {
        order.push(n.task)
        return { ok: true, text: n.task }
      },
      {
        apart: async (wave) => wave.filter((n) => n.task !== 'b'),
      },
    )
    expect(order).toEqual(['a', 'c', 'b'])
    expect(nodes.map((n) => n.attempts)).toEqual([1, 1, 1])
  })
  test('a part a failed dependency blocks is skipped, and runs again when the dependency is reopened', async () => {
    const nodes = [node('a'), node('b', [0])]
    let tries = 0
    const run = async (n) =>
      n.task === 'a' && ++tries === 1 ? { ok: false, text: 'rate limited' } : { ok: true, text: 'ok' }
    await schedule(nodes, run)
    expect(nodes.map((n) => n.state)).toEqual(['failed', 'skipped'])
    reopen(nodes, nodes[0])
    await schedule(nodes, run)
    expect(nodes.map((n) => n.state)).toEqual(['done', 'done'])
    expect(nodes[0].attempts).toBe(2)
  })
  test('a passing failure is retried, a missing answer is asked for, and attempts are capped', async () => {
    const nodes = [
      node('a', [], { state: 'failed', attempts: 1, result: { ok: false, text: 'HTTP 429' } }),
      node('b', [], { state: 'failed', attempts: 1, result: { ok: false, text: 'which folder?' } }),
      node('c', [], { state: 'failed', attempts: 2, result: { ok: false, text: 'timeout' } }),
    ]
    const r = await recoveryOf(
      judging((k) => (k === 'a1' ? 1 : k === 'r1' ? 0 : k.startsWith('r') ? 1 : 0)),
      nodes,
    )
    expect(r.retry.map((n) => n.task)).toEqual(['a'])
    expect(r.ask.map((n) => n.task)).toEqual(['b'])
  })
  test('no answer from the decision model: nothing is retried and everything goes together as the dependencies allow', async () => {
    const down = { judge: async () => null }
    const nodes = [node('a', [], { state: 'failed', attempts: 1, result: { ok: false, text: 'x' } })]
    expect(await recoveryOf(down, nodes)).toEqual({ retry: [], ask: [] })
    expect((await together(down, [node('a'), node('b')])).length).toBe(2)
  })
})
