import { describe, expect, test } from 'bun:test'

describe('connectors through the daemon', () => {
  test('lists the daemon connectors and catalog, connects one, and says so without a daemon', async () => {
    const { createConnectors } = await import('../../src/client/runtime/browser-hub/connectors.js')
    const calls = []
    const link = {
      paired: () => true,
      dropToolCache: () => calls.push('drop'),
      api: async (method, path, body) => {
        calls.push([method, path, body])
        return path.endsWith('/connectors')
          ? { ok: true, servers: [{ id: 'memory', status: 'connected' }], catalog: [{ id: 'memory', name: 'Memory' }] }
          : { ok: true }
      },
    }
    const c = createConnectors({ link })
    expect((await c.list()).servers[0].id).toBe('memory')
    expect((await c.catalog()).mcp[0].name).toBe('Memory')
    expect((await c.op('memory', 'connect', {})).ok).toBe(true)
    expect(calls).toContainEqual(['POST', '/api/daemon/connectors/connect', { id: 'memory' }])
    expect(calls).toContain('drop')
    const none = createConnectors({ link: { paired: () => false } })
    expect((await none.list()).servers).toEqual([])
    expect((await none.op('memory', 'connect')).error).toContain('daemon')
  })
})
