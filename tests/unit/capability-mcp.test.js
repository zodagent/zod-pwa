// Connected MCP servers on the capability kernel: the same questions asked in the same words, now from the tool's own hints.
import { expect, test } from 'bun:test'
import { governMcp, mcpApproval, pruneMcp } from '../../src/server/capability/mcp.js'
import { createRegistry } from '../../src/shared/capability/kernel.js'
import { clip } from '../../src/shared/text/clip.js'
import { callAuthorityKey } from '../../src/shared/tool-authority.js'

const hit = (over = {}) => ({
  server: 'notes',
  serverName: 'Notes App',
  trust: false,
  policy: '',
  agentName: 'notes_do_it',
  tool: {
    name: 'do-it',
    description: 'Does it.',
    inputSchema: { type: 'object', properties: { a: { type: 'string' } } },
    annotations: {},
  },
  ...over,
})

const approvedApi = async (name) => {
  const callId = `call-${name}`
  const memo = new Map()
  const api = { callId, memo: async (...args) => (args.length === 2 ? memo.get(args[0]) : memo.set(args[0], args[1])) }
  await api.memo(callAuthorityKey(callId), { callId, tool: name, targetTool: name, preapproved: true }, undefined)
  return api
}

// the rule as connectors/server.js had it, written out, to prove the kernel decides the same
const old = (h, args) => {
  if (h.policy === 'allow') return ''
  if (h.policy !== 'ask' && (h.trust || h.tool.annotations?.readOnlyHint)) return ''
  return `Use ${h.tool.name} on the connector "${h.serverName}"${Object.keys(args || {}).length ? ` with ${clip(JSON.stringify(args), 160)}` : ''}`
}

test('the question is asked in the same words, for every setting, trust and hint', () => {
  const reg = createRegistry()
  let checked = 0
  for (const policy of ['', 'ask', 'allow'])
    for (const trust of [false, true])
      for (const annotations of [{}, { readOnlyHint: true }, { destructiveHint: true }, { openWorldHint: true }])
        for (const args of [{}, { a: 'x', n: 1 }]) {
          const h = hit({ policy, trust, tool: { ...hit().tool, annotations } })
          expect(mcpApproval(h.agentName, args, h, reg)).toBe(old(h, args))
          checked++
        }
  expect(checked).toBe(48)
  expect(mcpApproval('nobody', {}, null, reg)).toBe('') // a tool that is not connected asks nothing (the call itself fails)
})

test("a connected tool is declared from its own hints and recorded, and the server's answer is handed back untouched", async () => {
  const reg = createRegistry()
  const seen = []
  reg.onEffect((e) => seen.push(e))
  const tool = {
    name: 'notes_do_it',
    description: '[MCP Notes App] Does it.',
    parameters: hit().tool.inputSchema,
    replay: 'unsafe',
    execute: async ({ a }) => ({ output: [{ type: 'text', text: `did ${a}` }], isError: false }),
  }
  const governed = governMcp(hit({ tool: { ...hit().tool, annotations: { destructiveHint: true } } }), tool, reg)
  expect(governed.name).toBe('notes_do_it')
  expect(await governed.execute({ a: '1' }, await approvedApi(governed.name))).toEqual({
    output: [{ type: 'text', text: 'did 1' }],
    isError: false,
  })
  expect(reg.get('mcp.notes.do_it')).toMatchObject({ risk: 'destroy', untrusted: true, tool: 'notes_do_it' })
  expect(seen.at(-1)).toMatchObject({ capability: 'mcp.notes.do_it', status: 'done', source: 'agent', untrusted: true })
})

test('the registry follows the server: a tool that went away is dropped, one that stays is kept', () => {
  const reg = createRegistry()
  const mk = (h) =>
    governMcp(
      h,
      { name: h.agentName, description: 'x', parameters: {}, execute: async () => ({ output: [], isError: false }) },
      reg,
    )
  const a = hit()
  const b = hit({ agentName: 'notes_other', tool: { ...hit().tool, name: 'other' } })
  mk(a)
  mk(b)
  expect(
    reg
      .list({ prefix: 'mcp.' })
      .map((c) => c.id)
      .sort(),
  ).toEqual(['mcp.notes.do_it', 'mcp.notes.other'])
  pruneMcp([a], reg)
  expect(reg.list({ prefix: 'mcp.' }).map((c) => c.id)).toEqual(['mcp.notes.do_it'])
  pruneMcp([], reg)
  expect(reg.list({ prefix: 'mcp.' })).toEqual([])
})
