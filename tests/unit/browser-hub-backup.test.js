import { describe, expect, test } from 'bun:test'
import { createBackup } from '../../src/client/runtime/browser-hub/backup.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'

/** A daemon that records what it is asked and answers shell commands from a table. */
function fakeLink({ paired = true, shell = {} } = {}) {
  const ran = []
  const written = {}
  const removed = []
  return {
    ran,
    written,
    removed,
    paired: () => paired,
    async call(name, args) {
      if (name === 'fs_write') {
        written[args.path] = args.content
        return { ok: true, text: '{}' }
      }
      if (name === 'fs_delete') {
        removed.push(args.path)
        return { ok: true, text: '{}' }
      }
      if (name === 'fs_read') return { ok: true, text: JSON.stringify({ content: shell[`read ${args.path}`] ?? '' }) }
      if (name === 'shell_run') {
        ran.push(args.command)
        const hit = Object.entries(shell).find(([k]) => args.command.startsWith(k))
        const [code, out] = hit ? hit[1] : [0, '']
        return { ok: true, text: JSON.stringify({ exitCode: code, stdout: out, stderr: '' }) }
      }
      return { ok: true, text: '{}' }
    },
  }
}

describe('git backup through the daemon', () => {
  test('says it needs the daemon when none is paired', async () => {
    const b = createBackup({ files: createFileStore(memoryAdapter()), link: fakeLink({ paired: false }) })
    const s = await b.route('/api/backup/git')
    expect(s).toMatchObject({ ok: true, linked: false })
    expect(s.error).toContain('daemon')
    expect((await b.route('/api/backup/git/push', {})).ok).toBe(false)
  })

  test('push writes the chats, leaves out caches and anything holding a key, commits and pushes', async () => {
    const files = createFileStore(memoryAdapter())
    await files.write('chats/a.md', 'hello')
    await files.write('workspace/settings.json', '{"theme":"dark"}')
    await files.write('cache/wallpaper-library.json', '[]')
    await files.write('notes/leak.md', 'my token: ghp_abcdefghijklmnopqrstuvwxyz0123456789')
    const link = fakeLink({
      shell: { 'git ls-files': [0, 'chats/a.md\nold/gone.md'], 'git diff --cached --quiet': [1, ''] },
    })
    const r = await createBackup({ files, link }).route('/api/backup/git/push', {})
    expect(r).toMatchObject({ ok: true, files: 2, skipped: 1 })
    expect(Object.keys(link.written).sort()).toEqual([
      '~/zod-backup/chats/a.md',
      '~/zod-backup/workspace/settings.json',
    ])
    expect(link.removed).toEqual(['~/zod-backup/old/gone.md'])
    expect(link.ran.some((c) => c.startsWith('git commit'))).toBe(true)
    expect(link.ran.at(-1)).toBe('git push -u origin HEAD')
  })

  test('a failed push is reported, and pull reads the folder back into the browser', async () => {
    const files = createFileStore(memoryAdapter())
    const bad = fakeLink({ shell: { 'git push': [1, 'permission denied'] } })
    expect(await createBackup({ files, link: bad }).route('/api/backup/git/push', {})).toMatchObject({
      ok: false,
      error: 'permission denied',
    })
    const good = fakeLink({ shell: { 'git ls-files': [0, 'chats/z.md'], 'read ~/zod-backup/chats/z.md': 'from git' } })
    expect(await createBackup({ files, link: good }).route('/api/backup/git/pull', {})).toEqual({ ok: true, files: 1 })
    expect(await files.read('chats/z.md')).toBe('from git')
  })

  test('linking takes an address, or makes a private repository with gh', async () => {
    const link = fakeLink()
    const b = createBackup({ files: createFileStore(memoryAdapter()), link })
    expect((await b.route('/api/backup/git/link', { url: 'nonsense' })).ok).toBe(false)
    expect((await b.route('/api/backup/git/link', { url: 'https://github.com/me/zod-backup-repo' })).ok).toBe(true)
    expect(link.ran.at(-1)).toBe("git remote add origin 'https://github.com/me/zod-backup-repo'")
    await b.route('/api/backup/git/link', { create: true })
    expect(link.ran.at(-1)).toContain('gh repo create zod-backup-repo --private')
  })
})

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
