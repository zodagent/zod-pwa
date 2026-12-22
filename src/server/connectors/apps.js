// ── MCP Apps (server side): the `ui://` pages a connector ships, and the calls those pages make ─────────────────────────────
// The page itself runs in a sandboxed frame in the browser (client/connectors/mcpAppBridge.js); everything it asks for arrives here,
// under the same policy as the agent's own calls: a tool its server hides from pages is refused, `off` is off, and one that changes
// something asks first through the host's Allow / Deny channel unless the person trusts the server or set it to allow.

import { registry } from '../capability/bridge.js'
import { governMcp } from '../capability/mcp.js'
import { conns, resultText, toolNameFor } from './mcp-client.js'
import { UI_MIME, uiOfTool } from './sources.js'

const connected = (id) => {
  const k = conns.get(id)
  if (k?.status !== 'connected') throw new Error('connect the server first')
  return k
}
const isPage = (uri) => /^ui:\/\//.test(String(uri || ''))

function mergeAppResources(found, resources) {
  for (const x of resources) {
    if (!isPage(x.uri)) continue
    const known = found.get(x.uri)
    if (known) {
      if (x.title || x.name) known.title = x.title || x.name
      if (x.description) known.description = x.description
    } else
      found.set(x.uri, {
        uri: x.uri,
        name: x.name || x.uri,
        title: x.title || x.name || x.uri,
        description: x.description || '',
        tool: '',
      })
  }
}

// the pages its tools point at, plus any listed `ui://` resource
export async function listApps(id) {
  const k = connected(id)
  const found = new Map()
  for (const t of k.tools) {
    const u = uiOfTool(t)
    if (u.uri) found.set(u.uri, { uri: u.uri, name: t.name, title: t.name.replace(/[_-]+/g, ' '), tool: t.name })
  }
  try {
    mergeAppResources(found, (await k.request('resources/list', {}, 15000))?.resources || [])
  } catch {
    // a server with no resources is fine: its tools still point at pages
  }
  return [...found.values()]
}

export async function readApp(id, uri) {
  const k = connected(id)
  if (!isPage(uri)) throw new Error('only ui:// pages can be opened')
  const r = await k.request('resources/read', { uri }, 30000)
  const c = (r?.contents || []).find((x) => typeof x.text === 'string' || typeof x.blob === 'string')
  if (!c) throw new Error(`the server returned no page for ${uri}`)
  const html = typeof c.text === 'string' ? c.text : Buffer.from(c.blob, 'base64').toString('utf8')
  if (html.length > 4_000_000) throw new Error('that page is too large (over 4 MB)')
  return { html, mimeType: c.mimeType || UI_MIME, meta: c._meta || r?._meta || {} }
}

export function appToolCheck(id, tool) {
  const k = connected(id)
  const t = k.tools.find((x) => x.name === tool)
  if (!t) throw new Error(`"${tool}" is not a tool of ${k.cfg.name}`)
  if (!uiOfTool(t).app) throw new Error(`"${tool}" is not available to pages`)
  return { server: k.cfg.name, tool: t.name }
}

let approvalAsk = null
/** The hub's one Allow / Deny channel; a sandboxed page never approves on the person's behalf. */
export const setAppApproval = (fn) => {
  approvalAsk = fn
}
/** The host export uses the same Allow / Deny channel as connector pages. */
export const connectorApproval = () => approvalAsk

function appCapability(id, tool) {
  const k = connected(id)
  const t = k.tools.find((x) => x.name === tool)
  const hit = {
    server: id,
    serverName: k.cfg.name,
    trust: !!k.cfg.trust,
    policy: k.cfg.toolPolicy?.[t.name] || '',
    tool: t,
    agentName: toolNameFor(id, t.name),
  }
  governMcp(hit, {
    name: hit.agentName,
    description: `[MCP ${hit.serverName}] ${t.description || t.name}`.slice(0, 1024),
    parameters: t.inputSchema || { type: 'object', properties: {} },
    replay: t.annotations?.readOnlyHint ? 'safe' : 'unsafe',
    async execute(args, api) {
      const r = await k.callTool(t.name, args, api?.signal)
      const out = resultText(r)
      if (api?.surface === 'app') return { ...r, text: out.text }
      return { output: [{ type: 'text', text: out.text.slice(0, 40000) }], isError: out.isError }
    },
  })
  return registry.list().find((c) => c.tool === hit.agentName)
}

export async function callAppTool(id, tool, args = {}) {
  appToolCheck(id, tool)
  const cap = appCapability(id, tool)
  const r = await registry.call(cap.id, args, {
    source: 'person',
    reason: 'mcp-app',
    override: cap.override?.() || '',
    ask: approvalAsk || undefined,
    api: { surface: 'app' },
  })
  if (!r.ok) throw new Error(r.error)
  return r.value
}
