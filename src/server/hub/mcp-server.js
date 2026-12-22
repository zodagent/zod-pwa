// ── Zod as an MCP server (Streamable HTTP, JSON responses) ─────────────────────────────────────────────────────────────────────
//   claude mcp add --transport http zod http://127.0.0.1:8790/mcp
// The same harness the in-app agent has, for Claude Code, OpenCode and other clients: capability_find says what exists, capability_do does one thing,
// routine_run composes many into one short program, the routine tools keep a solution that runs with no model, and every plugin's own tools.
// Reads just work. A change needs the person's switch ("let MCP clients run actions that change things"), the person's answer in Zod,
// and a connection from this computer: the app has no login, so a client over the network only reads.
// A browser page on another origin cannot reach the endpoint (DNS-rebinding guard).
import { randomUUID } from 'node:crypto'
import { personOnly } from '../../shared/person-only.js'
import { callAuthorityKey } from '../../shared/tool-authority.js'
import { zodTools } from '../../zod/tools.js'
import { PROGRAM_FIRST_PROMPT } from '../agent/prompt-rules.js'
import { policyOf } from '../agent/tool-policy.js'
import { callTool, registry } from '../capability/bridge.js'
import { annotationsFor, governTools } from '../capability/declared.js'
import { approvalSentence } from '../capability/do-approval.js'
import { metaTools, resolveCapability, toolNameOf } from '../capability/meta-tools.js'
import { scriptInspection, scriptTools } from '../capability/script-tool.js'
import { appSettings, updateSettings } from '../core/settings.js'
import { ensureCapabilities } from '../schedules/capabilities.js'
import { savedRoutines } from '../schedules/zod-routines.js'

const PROTOCOL = '2025-03-26'
// The person has switched on BOTH "let MCP clients run actions that change things" and Auto (run without asking): then a local MCP client's
// change goes ahead without a card. What only the person may decide (person-only.js) is never skipped, and a remote client never changes anything.
const mcpAuto = () => {
  try {
    return appSettings().yolo === true
  } catch {
    return false
  }
}
const text = (t, isError = false) => ({
  content: [{ type: 'text', text: typeof t === 'string' ? t : JSON.stringify(t, null, 1) }],
  ...(isError ? { isError: true } : {}),
})
export const mcpAllow = () => {
  try {
    return appSettings().mcpAllowActions === true
  } catch {
    return false
  }
}

/** every tool this server offers: the meta tools, the plugins' own, with the plugin that owns each */
async function toolTable(reg) {
  await ensureCapabilities() // zod.app, zod.records, zod.chat and the rest are there for a script an outside agent runs, as they are for a routine
  const owner = new Map(),
    all = [
      ...metaTools(reg),
      ...scriptTools(reg),
      ...zodTools(reg, { routines: savedRoutines, ready: ensureCapabilities }),
    ]
  try {
    const { connectorHooks } = await import('../connectors/server.js')
    for (const t of connectorHooks.agent() || []) {
      owner.set(t.name, connectorHooks)
      all.push(t)
    }
  } catch {
    /* the connectors' tools are not served */
  }
  const seen = new Set()
  return {
    owner,
    tools: governTools(
      all.filter((t) => (seen.has(t.name) ? false : seen.add(t.name))),
      reg,
    ),
  }
}

const localOrigin = (origin) => {
  if (!origin) return true
  try {
    return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(new URL(origin).hostname)
  } catch {
    return false
  }
}

let approvalAsk = null
/** The hub's one Allow / Deny channel; an MCP client never approves on the person's behalf. */
export const setMcpApproval = (fn) => {
  approvalAsk = fn
}

function mcpApi(callId) {
  const memo = new Map()
  return {
    conversationId: 'mcp',
    callId,
    memo: async (...args) => (args.length === 2 ? memo.get(args[0]) : memo.set(args[0], args[1])),
  }
}

export function createMcp({ approvalFor, ask = approvalAsk, reg = registry }) {
  const blocked = (remote) =>
    remote
      ? 'A connection over the network can only read. Ask on this computer.'
      : 'This changes things, and the person has not let MCP clients do that: ask them to switch on "let MCP clients run actions that change things" in Zod.'
  const describe = (t) => ({
    name: t.name,
    description: t.description,
    annotations: annotationsFor(t),
    inputSchema: JSON.parse(JSON.stringify(t.parameters)),
  })
  const targetOf = (name, rest) => {
    const cap = resolveCapability(name === 'capability_do' ? rest.id : name, reg)
    const tool = cap ? toolNameOf(cap) : name
    const args = name === 'capability_do' ? (rest.args && typeof rest.args === 'object' ? rest.args : {}) : rest
    return { cap, tool, args }
  }

  const risky = (target, tool) => (target.cap ? target.cap.risk !== 'read' : tool.replay !== 'safe')

  async function scriptPermission(target, tool, remote) {
    if (target.tool !== 'routine_run') return { inspection: null }
    if (risky(target, tool) && (remote || !mcpAllow())) return { error: text(blocked(remote), true) }
    const inspection = await scriptInspection(target.args, approvalFor, reg)
    if (!inspection.ok) return { error: text('The script could not be planned safely, so nothing ran.', true) }
    return { inspection }
  }

  async function targetApproval(name, rest, feature, target, inspection) {
    if (inspection) return inspection.card
    const said = (await approvalFor(name, rest, feature)) || ''
    if (!target.cap) return said
    const set = target.cap.override?.() || policyOf(target.tool)
    return approvalSentence(target.cap, reg.decide(target.cap, target.args, { override: set }), set, said)
  }

  async function authorize(name, rest, tool, feature, remote, api) {
    const target = targetOf(name, rest)
    const permitted = await scriptPermission(target, tool, remote)
    if (permitted.error) return permitted
    const { inspection } = permitted
    const need = await targetApproval(name, rest, feature, target, inspection)
    if ((need || risky(target, tool)) && (remote || !mcpAllow())) return { error: text(blocked(remote), true) }
    if (need && !(mcpAuto() && !remote && mcpAllow() && !personOnly(name, rest))) {
      if (!ask) return { error: text(`This needs the person's approval in Zod: ${need}`, true) }
      if (!(await ask({ text: need }))) return { error: text('The person did not allow it.', true) }
    }
    return {
      authority: {
        callId: api.callId,
        tool: name,
        targetTool: target.tool,
        source: 'mcp',
        reason: 'mcp',
        preapproved: true,
        unattended: remote,
        ...(inspection
          ? {
              scriptCode: String(target.args.code || ''),
              effects: inspection.effects,
              scriptRoutines: inspection.routines,
            }
          : {}),
      },
    }
  }

  async function execute(name, rest, tool, authority, api) {
    await api.memo(callAuthorityKey(authority.callId), authority, undefined)
    let r
    if (name === 'capability_do') {
      const value = await tool.execute(rest, api, undefined)
      r = { ok: !value.isError, value, error: value.isError ? value.output?.[0]?.text : undefined }
    } else {
      r = await callTool(name, rest, { ...authority, ask, api }, reg)
    }
    if (!r.ok) return text(r.value?.error || r.error, true)
    return {
      content: r.value?.output || [{ type: 'text', text: '' }],
      ...(r.value?.isError ? { isError: true } : {}),
    }
  }

  async function call(name, args, remote) {
    const { tools, owner } = await toolTable(reg)
    const tool = tools.find((t) => t.name === name)
    if (!tool) return null
    const { confirm: _confirm, ...rest } = args
    const api = mcpApi(randomUUID())
    const allowed = await authorize(name, rest, tool, owner.get(name), remote, api)
    if (allowed.error) return allowed.error
    try {
      return await execute(name, rest, tool, allowed.authority, api)
    } catch (e) {
      return text(`The tool failed: ${String(e?.message || e)}`, true)
    }
  }

  async function message(m, remote = false) {
    const id = m.id
    const ok = (result) => ({ jsonrpc: '2.0', id, result })
    const bad = (code, msg) => ({ jsonrpc: '2.0', id, error: { code, message: msg } })
    if (m.method === undefined || id === undefined || id === null) return null // a response, or a notification
    switch (m.method) {
      case 'initialize':
        return ok({
          protocolVersion: PROTOCOL,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'zod', version: '3' },
          instructions: PROGRAM_FIRST_PROMPT,
        })
      case 'ping':
        return ok({})
      case 'tools/list':
        return ok({ tools: (await toolTable(reg)).tools.map(describe) })
      case 'tools/call': {
        const r = await call(m.params?.name, m.params?.arguments || {}, remote)
        return r ? ok(r) : bad(-32602, `unknown tool "${m.params?.name}"`)
      }
      default:
        return bad(-32601, `method not found: ${m.method}`)
    }
  }

  // POST carries JSON-RPC (a message or a batch); there is no server-initiated stream
  async function handle(req, remote = false) {
    if (!localOrigin(req.headers.get('origin'))) return new Response('forbidden origin', { status: 403 })
    if (req.method === 'GET')
      return new Response('this endpoint answers POST', { status: 405, headers: { allow: 'POST' } })
    if (req.method === 'DELETE') return new Response(null, { status: 200 })
    if (req.method !== 'POST') return new Response('method not allowed', { status: 405 })
    let body
    try {
      body = await req.json()
    } catch {
      return Response.json(
        { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } },
        { status: 400 },
      )
    }
    const msgs = Array.isArray(body) ? body : [body]
    const out = (await Promise.all(msgs.map((m) => message(m, remote)))).filter(Boolean)
    if (!out.length) return new Response(null, { status: 202 })
    return Response.json(Array.isArray(body) ? out : out[0], { headers: { 'cache-control': 'no-store' } })
  }
  return { handle, message }
}

/** the `http` hook a part mounts: /mcp, and the address plus the person's switch at /flow/mcp-settings */
export function mcpHttp() {
  let mcp = null
  const server = async () => {
    if (mcp) return mcp
    const { approvalFor: core, extraApprovalFor } = await import('../agent/core-tools.js')
    mcp = createMcp({
      ask: approvalAsk ? (q) => approvalAsk(q) : undefined,
      approvalFor: async (name, args, feature) =>
        core(name, args) ||
        (feature?.approvalFor ? feature.approvalFor(name, args) : '') ||
        (await extraApprovalFor(name, args)),
    })
    return mcp
  }
  return async (req, url, remote) => {
    const path = url.pathname
    if (path === '/mcp') return (await server()).handle(req, remote)
    if (path === '/flow/mcp-settings') {
      if (remote) return Response.json({ ok: false, error: 'local only' }, { status: 403 })
      if (req.method === 'POST') {
        const b = await req.json().catch(() => ({}))
        try {
          updateSettings((s) => ({ ...s, mcpAllowActions: !!b.allowActions }))
        } catch {
          /* not saved */
        }
      }
      return Response.json(
        {
          ok: true,
          url: `${url.origin}/mcp`,
          command: `claude mcp add --transport http zod ${url.origin}/mcp`,
          allowActions: mcpAllow(),
        },
        { headers: { 'cache-control': 'no-store' } },
      )
    }
    return null
  }
}
