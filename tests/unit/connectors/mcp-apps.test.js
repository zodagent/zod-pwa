// MCP Apps: a pasted link becomes a connector config, a server's ui:// pages are listed and read, and a page's tool calls obey
// the same policy as the agent's (visibility, off, ask first).
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const was = { ZOD_CONNECTORS_DIR: process.env.ZOD_CONNECTORS_DIR }
process.env.ZOD_CONNECTORS_DIR = mkdtempSync(join(tmpdir(), 'zod-mcp-apps-'))
const mcp = await import('../../../src/server/connectors/mcp-client.js')
const apps = await import('../../../src/server/connectors/apps.js')
const { registry } = await import('../../../src/server/capability/bridge.js')
const { fromLink, uiOfTool } = await import('../../../src/server/connectors/sources.js')
const APP = join(import.meta.dir, '../../fixtures/mcp-app-server.js')
const ids = []
let allow = true
const asked = []
beforeAll(() =>
  apps.setAppApproval(async (q) => {
    asked.push(q.text)
    return allow
  }),
)
afterAll(() => {
  for (const id of ids) {
    try {
      mcp.removeServer(id)
    } catch {
      /* already gone */
    }
  }
  mcp.stopMcp()
  apps.setAppApproval(null)
})

test('a repository link runs from the repository, a server address is HTTP, a command stays a command', () => {
  const a = fromLink('https://github.com/zodagent/shop')
  expect(a).toMatchObject({ transport: 'stdio', command: 'bunx', args: ['github:zodagent/shop'], name: 'Shop' })
  expect(fromLink('github:zodagent/shop#v2').args).toEqual(['github:zodagent/shop#v2'])
  expect(fromLink('zodagent/shop@main').args).toEqual(['github:zodagent/shop#main'])
  const h = fromLink('https://apps.example.com/mcp', { token: 'abc' })
  expect(h).toMatchObject({
    transport: 'http',
    url: 'https://apps.example.com/mcp',
    headers: { authorization: 'Bearer abc' },
  })
  expect(fromLink('https://apps.example.com/sse').transport).toBe('sse')
  expect(fromLink('npx -y @acme/zod-shop-mcp')).toMatchObject({
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@acme/zod-shop-mcp'],
  })
  expect(fromLink('docker run ghcr.io/acme/shop:1').args.slice(0, 3)).toEqual(['run', '-i', '--rm'])
  expect(() => fromLink('')).toThrow(/paste/)
})

test('a tool names its page and who may call it', () => {
  expect(uiOfTool({ _meta: { ui: { resourceUri: 'ui://a/b' } } })).toEqual({ uri: 'ui://a/b', model: true, app: true })
  expect(uiOfTool({ _meta: { 'ui/resourceUri': 'ui://a/c' } }).uri).toBe('ui://a/c')
  expect(uiOfTool({ _meta: { ui: { visibility: ['app'] } } })).toMatchObject({ model: false, app: true })
  expect(uiOfTool({ _meta: { ui: { resourceUri: 'https://evil/x' } } }).uri).toBe('')
})

test('pages are listed and read; page-only tools stay away from the agent; a page may not call what is hidden from it', async () => {
  const cfg = await mcp.saveServer({
    id: `apps-${process.pid}`,
    name: 'Demo',
    transport: 'stdio',
    command: process.execPath,
    args: [APP],
  })
  ids.push(cfg.id)
  for (let i = 0; i < 150 && mcp.mcpStatus().find((x) => x.id === cfg.id)?.status !== 'connected'; i++)
    await Bun.sleep(100)
  const pages = await apps.listApps(cfg.id)
  expect(pages.map((a) => a.uri)).toEqual(['ui://demo/board']) // file:// is not a page
  const page = await apps.readApp(cfg.id, 'ui://demo/board')
  expect(page.html).toContain('<h1 id="t">Board</h1>')
  await expect(apps.readApp(cfg.id, 'file:///etc/passwd')).rejects.toThrow(/only ui/)

  const agent = mcp
    .connectedTools()
    .filter((t) => t.server === cfg.id)
    .map((t) => t.tool.name)
    .sort()
  expect(agent).toEqual(['board', 'say']) // refresh and post are the page's, not the model's

  expect(apps.appToolCheck(cfg.id, 'refresh')).toEqual({ server: 'Demo', tool: 'refresh' })
  expect(apps.appToolCheck(cfg.id, 'post')).toEqual({ server: 'Demo', tool: 'post' })
  expect(() => apps.appToolCheck(cfg.id, 'say')).toThrow(/not available to pages/)
  expect(() => apps.appToolCheck(cfg.id, 'nope')).toThrow(/not a tool/)
})

test('a page call changes things only through the kernel and the host’s approval; off is off', async () => {
  const id = ids[0]
  allow = false
  await expect(apps.callAppTool(id, 'post', { id: 'X' })).rejects.toThrow(/did not allow/)
  expect(asked.at(-1)).toContain('Use post on the connector "Demo"')
  allow = true
  const done = await apps.callAppTool(id, 'post', { id: 'X' })
  expect(done.text).toBe('post ok')
  expect(registry.effects(1)[0]).toMatchObject({
    capability: `mcp.${id.replace(/-/g, '_')}.post`,
    source: 'person',
    status: 'done',
  })
  expect((await apps.callAppTool(id, 'refresh', {})).structuredContent).toEqual({ rows: 3 })
  mcp.setToolPolicy(id, { post: 'off' })
  await expect(apps.callAppTool(id, 'post', { id: 'X' })).rejects.toThrow(/turned off/)
  mcp.setToolPolicy(id, { post: 'allow' })
})

afterAll(() => {
  for (const [k, v] of [['ZOD_CONNECTORS_DIR', was.ZOD_CONNECTORS_DIR]]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
