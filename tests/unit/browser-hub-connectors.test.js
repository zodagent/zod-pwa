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

describe('browsing folders through the daemon', () => {
  test('lists the sub-folders of a path, hides dot folders and files, and says what is needed without a daemon', async () => {
    const { createFolders, parentOf } = await import('../../src/client/runtime/browser-hub/folders.js')
    const seen = []
    const link = {
      paired: () => true,
      call: async (_n, a) => {
        seen.push(a.path)
        const path = a.path === '~' ? '/home/me' : a.path
        return {
          ok: true,
          text: JSON.stringify({
            path,
            entries: [
              { name: 'Documents', type: 'dir' },
              { name: '.cache', type: 'dir' },
              { name: 'notes.txt', type: 'file' },
              { name: 'Music', type: 'dir' },
            ],
          }),
        }
      },
    }
    const f = createFolders({ link })
    expect(await f.browse('')).toEqual({
      ok: true,
      path: '/home/me',
      home: '/home/me',
      parent: '/home',
      dirs: ['Documents', 'Music'],
    })
    const deeper = await f.browse('?path=%2Fhome%2Fme%2FDocuments')
    expect(deeper.parent).toBe('/home/me')
    expect(deeper.home).toBe('/home/me')
    expect(parentOf('/')).toBe('')
    expect(parentOf('/home')).toBe('/')
    expect(parentOf('C:\\Users\\me')).toBe('C:\\Users')
    const none = await createFolders({ link: { paired: () => false } }).browse('')
    expect(none.ok).toBe(false)
    expect(none.error).toContain('daemon')
  })
})
