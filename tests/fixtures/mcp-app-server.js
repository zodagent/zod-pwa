// A tiny MCP App server over stdio for the tests: a `ui://demo/board` page, a model+app read tool `board`,
// an app-only `refresh` (read-only) and an app-only `post` that changes something (so it must ask).
import { createInterface } from 'node:readline'

const UI = { resourceUri: 'ui://demo/board' }
const tools = [
  { name: 'board', description: 'Show the board', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true }, _meta: { ui: UI } },
  { name: 'refresh', description: 'Page only: reload rows', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true }, _meta: { ui: { visibility: ['app'] } } },
  { name: 'post', description: 'Page only: post a document', inputSchema: { type: 'object', properties: { id: { type: 'string' } } }, _meta: { ui: { visibility: ['app'] } } },
  { name: 'say', description: 'Model only', inputSchema: { type: 'object', properties: {} }, _meta: { ui: { visibility: ['model'] } } },
]
// the page speaks the MCP Apps protocol by hand (what the official ext-apps SDK does for a real app)
const page = `<!doctype html><title>Board</title><body style="font:14px system-ui;margin:12px;color:var(--color-text-primary);background:var(--color-background-primary)">
<h1 id="t">Board</h1><p id="out">waiting</p><button id="r">refresh</button> <button id="p">post</button> <button id="n">fetch (must be blocked)</button>
<script>
let id = 0; const pend = {}
const rpc = (method, params) => new Promise((res) => { pend[++id] = res; parent.postMessage({ jsonrpc: '2.0', id, method, params }, '*') })
const note = (method, params) => parent.postMessage({ jsonrpc: '2.0', method, params }, '*')
const show = (t) => (document.getElementById('out').textContent = t)
addEventListener('message', (e) => {
  const m = e.data
  if (m.id && pend[m.id]) return pend[m.id](m.result || m.error)
  if (m.method === 'ui/notifications/tool-result') show('tool-result: ' + JSON.stringify(m.params.structuredContent))
  if (m.method === 'ui/notifications/host-context-changed') document.body.dataset.ctx = JSON.stringify(m.params.theme)
})
rpc('ui/initialize', { protocolVersion: '2025-11-21', appInfo: { name: 'board', version: '1' }, appCapabilities: {} }).then((r) => {
  document.body.dataset.theme = r.hostContext.theme; note('ui/notifications/initialized', {}); note('ui/notifications/size-changed', { height: 220 })
})
document.getElementById('r').onclick = async () => show('refresh: ' + JSON.stringify(await rpc('tools/call', { name: 'refresh', arguments: {} })))
document.getElementById('p').onclick = async () => show('post: ' + JSON.stringify(await rpc('tools/call', { name: 'post', arguments: { id: 'X' } })))
document.getElementById('n').onclick = () => fetch('/api/connectors').then(() => show('NOT BLOCKED'), () => show('blocked'))
</script>`
const send = (m) => process.stdout.write(`${JSON.stringify(m)}\n`)
createInterface({ input: process.stdin }).on('line', (line) => {
  let m
  try {
    m = JSON.parse(line)
  } catch {
    return
  }
  if (m.id == null) return
  const ok = (result) => send({ jsonrpc: '2.0', id: m.id, result })
  if (m.method === 'initialize') {
    process.stderr.write(`caps ${JSON.stringify(m.params.capabilities.extensions || {})}\n`)
    ok({ protocolVersion: '2025-03-26', capabilities: { tools: {}, resources: {} }, serverInfo: { name: 'demo', version: '1' } })
  } else if (m.method === 'tools/list') ok({ tools })
  else if (m.method === 'resources/list') ok({ resources: [{ uri: 'ui://demo/board', name: 'board', mimeType: 'text/html;profile=mcp-app' }, { uri: 'file:///x', name: 'x' }] })
  else if (m.method === 'resources/read') ok({ contents: [{ uri: m.params.uri, mimeType: 'text/html;profile=mcp-app', text: page }] })
  else if (m.method === 'tools/call') ok({ content: [{ type: 'text', text: `${m.params.name} ok` }], structuredContent: { rows: 3 } })
  else send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'unknown method' } })
})
