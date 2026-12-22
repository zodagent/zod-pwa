// ── Connectors (MCP servers): the server side ─────────────────────────────────────────
// The API the Connectors page talks to, every connected server's tools as the agent's own (mcp_<server>_<tool>), what the agent is
// told about them, and which calls ask first. Connections live on the main thread only.

import { z } from 'zod'
import { defineTool } from '../../engine/define.js'
import { statePath } from '../core/data-root.js'
import { readJson, writeJson } from '../core/files.js'
import { thread, toolsChanged } from '../hub/host.js'
import * as apps from './apps.js'
import * as mcp from './mcp-client.js'
import { fromLink } from './sources.js'

const text = (value, isError = false) => ({
  output: [{ type: /** @type {const} */ ('text'), text: typeof value === 'string' ? value : JSON.stringify(value) }],
  isError,
})
// ── every connected server's tools, as the agent's own ──
const permissive = { type: 'object', properties: {}, additionalProperties: true }
const usable = (schema) => {
  if (!schema || typeof schema !== 'object' || schema.type !== 'object') return permissive
  const s = { ...schema }
  delete s.$schema
  try {
    z.fromJSONSchema(s) // a schema the capability kernel cannot compile would make the tool uncallable: it falls back to taking any object
    return s
  } catch {
    return permissive
  }
}
function mcpTools() {
  const connected = mcp.connectedTools()
  pruneMcp(connected)
  return connected.map((t) =>
    governMcp(
      t,
      defineTool({
        name: t.agentName,
        description: `[MCP ${t.serverName}] ${t.tool.description || t.tool.name}`.slice(0, 1024),
        parameters: usable(t.tool.inputSchema),
        replay: t.tool.annotations?.readOnlyHint ? 'safe' : 'unsafe',
        async execute(args, api) {
          try {
            const r = await mcp.callMcpTool(t.agentName, args, api?.signal)
            return text(r.text.slice(0, 40000), r.isError)
          } catch (e) {
            return text({ error: String(e?.message || e) }, true)
          }
        },
      }),
    ),
  )
}

import { registry } from '../capability/bridge.js'
import { governMcp, mcpApproval, pruneMcp } from '../capability/mcp.js'
import { setInstallSource } from '../capability/meta-tools.js'
import { dropCapabilities } from './capabilities.js'
import { catalogState, searchRegistry } from './catalog.js'
import { everything } from './connector-registry.js'
import { suggestConnectors } from './suggest.js'

// ── every connector at once ──
// Zod on its own: one switch puts every MCP server away, so the shell and the agent (whose tools run on core) can be worked on
// with nothing else loaded. The ids it switched off are remembered, so Restore returns exactly what was there instead of turning
// on connectors the person had deliberately left off.
const WAS_OFF = () => statePath('connectors-was-off.json')
const remembered = () => {
  const v = readJson(WAS_OFF(), [])
  return Array.isArray(v) ? v : []
}
const switchOne = (s, on) => mcp.updateFlags(s.id, { enabled: on })
function switchAll(off) {
  const was = remembered()
  const targets = everything().filter((s) => !s.locked && (off ? !!s.enabled : was.includes(s.id)))
  const done = [],
    failed = []
  for (const s of targets) {
    try {
      switchOne(s, !off)
      done.push(s.id)
    } catch (e) {
      failed.push(`${s.id}: ${String(e?.message || e)}`)
    }
  }
  writeJson(WAS_OFF(), off ? [...new Set(was.concat(done))] : was.filter((id) => !done.includes(id)))
  return { off: off ? done : [], restored: off ? [] : done, failed }
}

/** Start the connections in this thread (the main thread only holds them). */
export function startConnectors() {
  // capability_find can say what could be installed when what is installed does not do the job (offline, from the built-in catalog)
  setInstallSource(suggestConnectors)
  if (thread === 'main') {
    mcp.onMcpChange(() => toolsChanged()) // a server connected, dropped or changed its tools: the agent takes them in again
    mcp.startMcp()
  }
}

const zod = { thread }

/** What the rest of the server calls: the page's API, the agent's tools, the approval sentence, the activity line and the timer. */
export const connectorHooks = (() => {
  return {
    // what Flows (and any plugin) may use: the connected servers, and one of their tools by name. A read-only tool is the only kind a dry run calls
    exports: {
      servers: () => mcp.mcpStatus(),
      tool: async (
        server,
        tool,
        args = {},
        { dry = true, ask = apps.connectorApproval(), preapproved = false } = {},
      ) => {
        const hit = mcp
          .connectedTools()
          .find(
            (x) => (x.serverId === server || x.serverName === server || x.server === server) && x.tool.name === tool,
          )
        if (!hit)
          throw new Error(`"${server}.${tool}" is not a connected tool (connect the server on the Connectors page)`)
        governMcp(hit, {
          name: hit.agentName,
          description: `[MCP ${hit.serverName}] ${hit.tool.description || hit.tool.name}`.slice(0, 1024),
          parameters: hit.tool.inputSchema || permissive,
          replay: hit.tool.annotations?.readOnlyHint ? 'safe' : 'unsafe',
          async execute(callArgs) {
            const r = await mcp.callMcpTool(hit.agentName, callArgs)
            return { text: r.text, isError: r.isError }
          },
        })
        const cap = registry.list().find((c) => c.tool === hit.agentName)
        const r = await registry.call(cap.id, args, {
          source: 'person',
          reason: 'connector-export',
          override: cap.override?.() || '',
          dry,
          ask,
          preapproved,
        })
        if (!r.ok) throw new Error(r.error)
        return r.dry ? { skipped: true } : r.value
      },
    },
    // /api/connectors (and /api/p/connectors): reading is open; adding or changing a server is only for someone at this computer
    api: async (seg, method, b, url, { remote }) => {
      const out = (j, status = 200) => ({ json: j, status })
      if (method === 'GET' && !seg.length) {
        mcp.startMcp()
        return out({ ok: true, servers: everything(), wasOff: remembered() })
      }
      if (method === 'GET' && seg[0] === 'catalog')
        return out({
          ok: true,
          ...catalogState(mcp.listConfigs()),
        })
      if (method === 'GET' && seg[0] === 'registry') {
        try {
          return out({ ok: true, rows: await searchRegistry(url.searchParams.get('q')) })
        } catch (e) {
          return out({ ok: false, error: `The MCP registry could not be reached: ${String(e?.message || e)}` })
        }
      }
      // MCP Apps: the pages a connector ships (read-only; the page itself runs in a sandboxed frame in the browser)
      if (method === 'GET' && seg[1] === 'apps') {
        try {
          return out({ ok: true, apps: await apps.listApps(decodeURIComponent(seg[0])) })
        } catch (e) {
          return out({ ok: false, error: String(e?.message || e) }, 400)
        }
      }
      if (method === 'GET' && seg[1] === 'app') {
        try {
          return out({
            ok: true,
            ...(await apps.readApp(decodeURIComponent(seg[0]), url.searchParams.get('uri') || '')),
          })
        } catch (e) {
          return out({ ok: false, error: String(e?.message || e) }, 400)
        }
      }
      if (method !== 'GET' && remote)
        return out({ ok: false, error: 'connectors can only be added or changed on the computer Zod runs on' }, 403)
      if (method !== 'GET') dropCapabilities() // whatever this changes, the next "what can you do" must see
      try {
        if (method === 'POST' && seg[0] === 'probe')
          return out({ ok: true, tools: await mcp.probeTools({ transport: b.transport, url: b.url }) })
        // every connector off at once, and back on: the shell on its own
        if (method === 'POST' && seg[0] === 'all_off') {
          const r = switchAll(true)
          return out({ ok: true, ...r, wasOff: remembered(), servers: everything() })
        }
        if (method === 'POST' && seg[0] === 'all_on') {
          const r = switchAll(false)
          return out({ ok: true, ...r, wasOff: remembered(), servers: everything() })
        }
        // a pasted repository link, command or server address becomes a connector (preview only, or save and connect)
        if (method === 'POST' && seg[0] === 'from-link') {
          const cfg = fromLink(b.link, { token: b.token })
          if (b.dryRun) return out({ ok: true, server: cfg })
          const saved = await mcp.saveServer(cfg)
          return out({ ok: true, added: saved.name, servers: everything() })
        }
        // a call made by a connector's page: same policy as the agent's, Allow / Deny decided by the person in the host
        if (method === 'POST' && seg[1] === 'app-call') {
          const r = await apps.callAppTool(decodeURIComponent(seg[0]), String(b.tool || ''), b.args || {})
          return out({
            ok: true,
            result: { content: r.content, structuredContent: r.structuredContent, isError: !!r.isError },
          })
        }
        if (method === 'POST' && seg[0] === 'import') {
          const list = mcp.parseImport(b.text || b.json || b)
          for (const c of list) await mcp.saveServer(c)
          return out({ ok: true, added: list.map((c) => c.name), servers: everything() })
        }
        if (method === 'POST' && !seg.length) {
          await mcp.saveServer(b.server || b, { replaceId: b.replaceId })
          return out({ ok: true, servers: everything() })
        }
        const id = decodeURIComponent(seg[0] || '')
        if (method === 'POST' && seg[1] === 'tools') {
          mcp.setToolPolicy(id, b.policy || {})
          return out({ ok: true, servers: everything() })
        }
        if (method === 'POST' && seg[1] === 'connect') {
          await mcp.connectServer(id)
          return out({ ok: true, servers: everything() })
        }
        if (method === 'POST' && seg[1] === 'disconnect') {
          mcp.disconnectServer(id)
          return out({ ok: true, servers: everything() })
        }
        if (method === 'POST' && seg[1] === 'flags') {
          mcp.updateFlags(id, b)
          return out({ ok: true, servers: everything() })
        }
        if (method === 'GET' && seg[1] === 'config') {
          const c = mcp.listConfigs().find((x) => x.id === id)
          return c ? out({ ok: true, server: c }) : out({ ok: false, error: 'no such server' }, 404)
        }
        if (method === 'DELETE' && seg.length === 1) {
          mcp.removeServer(id)
          return out({ ok: true, servers: everything() })
        }
      } catch (e) {
        return out({ ok: false, error: String(e?.message || e), servers: everything() }, 400)
      }
      return out({ ok: false, error: 'no such connectors route' }, 404)
    },
    agent: () => (zod.thread === 'main' ? mcpTools() : []),
    // a server's tool asks first unless the person trusts that server; a read-only tool never asks (the kernel decides: capability/mcp.js)
    approvalFor: (name, args = {}) => mcpApproval(name, args),
    activity: (name) => {
      const hit = mcp.serverOfTool(name)
      return hit ? `Using ${hit.tool.name} on ${hit.serverName}` : ''
    },
    tick: () => {
      if (zod.thread === 'main') mcp.startMcp()
    },
  }
})()
