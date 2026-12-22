// A chat that has not run a routine yet still has zod.app: the plan check completes the registry before it judges a call.
import { expect, test } from 'bun:test'
import { registry } from '../../src/server/capability/bridge.js'
import { withPreflight } from '../../src/server/capability/script-check.js'

test('zod.app.show is not refused as "does not exist" in a fresh process', async () => {
  let ran = 0
  const tool = withPreflight({
    name: 'routine_run',
    execute: async () => {
      ran++
      return { output: [{ type: 'text', text: '{"ok":true}' }] }
    },
  })
  const r = await tool.execute({ code: "return await zod.app.show({ screen: 'notifications' })" })
  expect(r.isError).toBeFalsy()
  expect(ran).toBe(1)
  expect(registry.get('app.show')).toBeTruthy()
})
