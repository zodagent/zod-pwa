// A tiny MCP server over stdio for the tests: tools `echo` (says back its text) and `add` (adds two numbers, read-only).
import { createInterface } from 'node:readline'

const tools = [
  { name: 'echo', description: 'Say the text back', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
  { name: 'add', description: 'Add two numbers', inputSchema: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } }, required: ['a', 'b'] }, annotations: { readOnlyHint: true } },
]
const send = (m) => process.stdout.write(JSON.stringify(m) + '\n')
createInterface({ input: process.stdin }).on('line', (line) => {
  let m
  try { m = JSON.parse(line) } catch { return }
  if (m.id == null) return
  if (m.method === 'initialize') send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'echo', version: '1' }, instructions: 'Echo things.' } })
  else if (m.method === 'tools/list') send({ jsonrpc: '2.0', id: m.id, result: { tools } })
  else if (m.method === 'tools/call') {
    const { name, arguments: a = {} } = m.params
    if (name === 'echo') send({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: 'echo: ' + a.text }] } })
    else if (name === 'add') send({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: String(Number(a.a) + Number(a.b)) }] } })
    else send({ jsonrpc: '2.0', id: m.id, result: { isError: true, content: [{ type: 'text', text: 'no tool ' + name }] } })
  } else send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'unknown method' } })
})
