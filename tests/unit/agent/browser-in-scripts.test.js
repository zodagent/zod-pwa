// A job in the browser is one script, not a click per model round trip: the browser tools are governed (a script reaches them as
// zod.browser.*) but are not put in front of the model.
import { expect, test } from 'bun:test'
import { defineTool, Type } from '../../../src/engine/define.js'
import { lazy } from '../../../src/server/agent/agent-parts.js'
import { registry } from '../../../src/server/capability/bridge.js'

const tool = (name) =>
  defineTool({
    name,
    replay: 'safe',
    description: name,
    parameters: Type.Object({}),
    async execute() {
      return { output: [{ type: 'text', text: '{}' }], isError: false }
    },
  })

test('browser tools are reachable from a script but not offered to the model', () => {
  const was = process.env.ZOD_EAGER_TOOLS
  process.env.ZOD_EAGER_TOOLS = '0' // the app never sets it; some tests do
  try {
    check()
  } finally {
    if (was === undefined) delete process.env.ZOD_EAGER_TOOLS
    else process.env.ZOD_EAGER_TOOLS = was
  }
})

function check() {
  const ext = lazy({ name: 'x', tools: [tool('browser_status'), tool('browser_snapshot'), tool('files_list')] })
  expect(ext.tools.map((t) => t.name)).toEqual(['files_list'])
  expect(registry.get('browser.status')).toBeTruthy()
  expect(registry.get('browser.snapshot')).toBeTruthy()
}
