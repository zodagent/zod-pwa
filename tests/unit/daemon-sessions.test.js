import { describe, expect, test } from 'bun:test'
import { createSessionChats, sessionIdOf, sessionRun } from '../../src/client/runtime/browser-hub/daemon-sessions.js'
import { fromMarkdown, toMarkdown } from '../../src/shared/chat-markdown.js'

const head = {
  id: 'mcp-ab12',
  title: 'Claude Code 2.1',
  client: 'Claude Code',
  since: 1000,
  last: 5000,
  calls: 3,
  failed: 1,
  savedBytes: 2048,
  rawBytes: 8192,
}
const calls = [
  { seq: 1, t: 1000, tool: 'fs_read', args: { path: '/a' }, result: '{"content":"x"}', ok: true },
  { seq: 2, t: 20000, tool: 'fs_read', args: { path: '/a' }, result: '{"unchanged":true}', ok: true },
  { seq: 3, t: 400000, tool: 'shell_run', args: { command: 'ls' }, error: 'exit 2', ok: false },
]

describe('MCP sessions as chats', () => {
  test('a session becomes a chat the app already reads: one message per burst, a failure marked', () => {
    const run = sessionRun(head, calls)
    expect(run.title).toBe('Claude Code 2.1 · MCP')
    expect(run.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'assistant'])
    expect(run.messages[0].text).toContain('3 calls, 1 failed')
    expect(run.messages[0].text).toContain('spared it 2.0 KB')
    const back = fromMarkdown(toMarkdown(run))
    expect(back.id).toBe('mcp-ab12')
    expect(back.messages[1].toolRuns.map((t) => t.name)).toEqual(['fs_read', 'fs_read'])
    expect(back.messages[2].toolRuns[0].status).toBe('err')
  })

  test('only chats/mcp-*.md are sessions', () => {
    expect(sessionIdOf('chats/mcp-ab12.md')).toBe('mcp-ab12')
    expect(sessionIdOf('chats/n1abc.md')).toBe('')
    expect(sessionIdOf('chats/mcp-../x.md')).toBe('')
    expect(sessionIdOf('journal/mcp-ab12.md')).toBe('')
  })

  test('listing, reading (once per change) and removing go to the daemon; no daemon means no sessions', async () => {
    const asked = []
    const link = {
      paired: () => true,
      api: async (method, path, body) => {
        asked.push(`${method} ${path.split('?')[0]}`)
        if (path.startsWith('/api/daemon/sessions?')) return { status: 200, json: { sessions: [head] } }
        if (path.startsWith('/api/daemon/sessions/mcp-ab12')) return { status: 200, json: { session: head, calls } }
        return { status: 200, json: { ok: true, body } }
      },
    }
    const s = createSessionChats({ link })
    expect((await s.entries()).map((e) => e.name)).toEqual(['mcp-ab12.md'])
    const a = await s.read('mcp-ab12')
    const b = await s.read('mcp-ab12')
    expect(a).toContain('# Claude Code 2.1 · MCP')
    expect(b).toBe(a)
    expect(asked.filter((x) => x === 'GET /api/daemon/sessions/mcp-ab12')).toHaveLength(1)
    expect(await s.read('mcp-zzzz')).toBeNull()
    await s.remove('mcp-ab12')
    expect(asked.at(-1)).toBe('POST /api/daemon/sessions/remove')

    const none = createSessionChats({ link: { paired: () => false, api: async () => ({ status: 500 }) } })
    expect(await none.entries()).toEqual([])
    const old = createSessionChats({ link: { paired: () => true, api: async () => ({ status: 404, json: null }) } })
    expect(await old.entries()).toEqual([])
  })
})
