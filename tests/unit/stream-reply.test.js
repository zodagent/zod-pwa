import { expect, test } from 'bun:test'
import { createAgents } from '../../src/client/runtime/browser-hub/agents.js'
import { readTurn, whyFailed } from '../../src/client/runtime/browser-hub/stream.js'

const bodyOf = (text) => ({ body: new Response(text).body })
const run = async (text) => {
  let said = ''
  const got = await readTurn(bodyOf(text), { onText: (t) => (said += t), onThink: () => {} })
  return { got, said }
}

test('a server that ignores stream:true and answers with one JSON body is read as an answer', async () => {
  const { got, said } = await run(
    JSON.stringify({
      model: 'm1',
      choices: [
        {
          message: { content: 'hello', tool_calls: [{ id: 'c1', function: { name: 'files_list', arguments: '{}' } }] },
        },
      ],
    }),
  )
  expect(got.text).toBe('hello')
  expect(said).toBe('hello')
  expect(got.model).toBe('m1')
  expect(got.calls).toEqual([{ id: 'c1', name: 'files_list', args: '{}' }])
})

test('a provider error in a plain body or inside a stream is reported, not an empty answer', async () => {
  await expect(run(JSON.stringify({ error: { message: 'out of credits' } }))).rejects.toThrow('out of credits')
  await expect(run('data: {"error":{"message":"402 nope"}}\n')).rejects.toThrow('402 nope')
})

test('a normal stream still works, and 402 is named', async () => {
  const { got } = await run('data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n')
  expect(got.text).toBe('hi')
  expect(whyFailed(new Error('HTTP 402: x'))).toContain('out of credits')
})

test('background agents started together never exceed the limit', async () => {
  const live = new Set()
  const agents = createAgents({
    files: { list: async () => [] }, // nothing is listed yet, as just after a start
    running: (id) => live.has(id),
    start: (id) => void live.add(id),
  })
  const rows = await Promise.all(Array.from({ length: 6 }, () => agents.spawn({ task: 'look' }, {})))
  expect(rows.filter(([ok]) => ok)).toHaveLength(3)
  expect(live.size).toBe(3)
})
