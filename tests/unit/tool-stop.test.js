import { expect, test } from 'bun:test'
import { processOf, stepStopped } from '../../src/client/three/canvas/stepStopped.js'
import { createLive } from '../../src/client/three/zodLive.js'

test('a stopped step is known live and in a saved chat', () => {
  expect(stepStopped({ stopped: true })).toBe(true)
  expect(stepStopped({ status: 'error', result: 'Stopped by the person. Do not run it again unless they ask.' })).toBe(
    true,
  )
  expect(stepStopped({ status: 'error', result: 'exit 1' })).toBe(false)
})

test('a background process has its button only while it runs', () => {
  const r = { name: 'shell_start', status: 'success', result: '{"cwd":"/x","id":"ab12","pid":7}' }
  expect(processOf(r, [{ id: 'ab12', running: true }])).toBe('ab12')
  expect(processOf(r, [{ id: 'ab12', running: false }])).toBe('')
  expect(processOf({ ...r, name: 'shell_run' }, [{ id: 'ab12', running: true }])).toBe('')
})

test('stopping a step names the chat and the step', async () => {
  const sent = []
  const live = createLive({
    fetchImpl: async (url, init) => {
      sent.push([url, JSON.parse(init.body)])
      return { json: async () => ({ ok: true, stopped: true }) }
    },
  })
  expect((await live.stopStep('c1', 't1')).stopped).toBe(true)
  expect(sent[0][0]).toEndWith('/api/stop-step')
  expect(sent[0][1]).toEqual({ runId: 'c1', step: 't1' })
})
