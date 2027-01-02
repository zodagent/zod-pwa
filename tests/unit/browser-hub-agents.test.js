import { describe, expect, test } from 'bun:test'
import { libraryTools, ZOD_TOOLS } from '../../src/client/runtime/browser-hub/zod-tools.js'

describe('agent/library tools (client-side)', () => {
  test('zod tools are daemon-only; only library tools are built client-side', () => {
    expect(ZOD_TOOLS).toEqual([])
    const tools = libraryTools([], [{ name: 'helper', description: 'helps' }])
    expect(tools.map((t) => t.function.name)).toEqual(['agent_run'])
  })
})
