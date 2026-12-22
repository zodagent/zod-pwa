// ── MCP servers the person connects: Zod as an MCP CLIENT ──────────────────────────────────────────────────────────────
// (local/mcp-server.js is the other direction: Zod serving its own tools to Claude Code.)
// The person adds servers on the MCP page (or pastes a Claude Desktop style { "mcpServers": { ... } } block). Each one is
//   stdio  { command, args, env, cwd }   a program on this computer, spoken to over its stdin/stdout
//   http   { url, headers }              Streamable HTTP (one POST per message; the answer is JSON or an event stream)
//   sse    { url, headers }              the older HTTP+SSE transport (a GET event stream + POSTs to the endpoint it names)
// Once connected, every tool the server lists becomes a tool of the chat agent (harness.js installs them as the "zod-mcp"
// extension, named mcp_<server>_<tool>). A server is "ask first" unless the person trusts it: each call then shows Allow / Deny.
// Only someone at this computer can add or change a server (local-hub.js refuses it over the network): a stdio server is a program.
import { spawn } from 'node:child_process'
import { createLogger } from '../core/logger.js'
import { once } from '../core/once.js'
import { listConfigs, saveConfigs } from './config-files.js'
import { clientCaps, uiOfTool } from './sources.js'

export { listConfigs }

const log = createLogger('MCP')
const PROTOCOL = '2025-03-26'
const CLIENT = { name: 'zod', version: '2' }

const slug = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24) || 'server'
export const toolNameFor = (server, tool) =>
  `mcp_${slug(server)}_${String(tool).replace(/[^a-zA-Z0-9_-]+/g, '_')}`.slice(0, 64)

// ── the saved list ──
const clean = (c) => {
  const transport = ['stdio', 'http', 'sse'].includes(c.transport) ? c.transport : c.url ? 'http' : 'stdio'
  const out = {
    id: slug(c.id || c.name),
    name: String(c.name || c.id || 'server')
      .trim()
      .slice(0, 60),
    transport,
    enabled: c.enabled !== false,
    trust: !!c.trust,
    description: String(c.description || '').slice(0, 300),
    // what the catalog knew about it (shown on its page), and what each of its tools may do: off | ask | allow
    meta:
      c.meta && typeof c.meta === 'object'
        ? Object.fromEntries(
            ['cat', 'domain', 'by', 'website', 'docs', 'popular']
              .filter((k) => c.meta[k])
              .map((k) => [k, String(c.meta[k]).slice(0, 200)]),
          )
        : {},
    toolPolicy:
      c.toolPolicy && typeof c.toolPolicy === 'object'
        ? Object.fromEntries(
            Object.entries(c.toolPolicy)
              .filter(([, v]) => ['off', 'ask', 'allow'].includes(v))
              .map(([k, v]) => [String(k), v]),
          )
        : {},
    ...(c.iconUrl && /^(https?:\/\/|data:image\/)/i.test(String(c.iconUrl))
      ? { iconUrl: String(c.iconUrl).slice(0, 2000) }
      : {}),
  }
  // a connector installed from a link remembers where it came from (so it can be updated, and its folder removed with it)
  if (c.source)
    Object.assign(out, {
      source: String(c.source),
      dir: String(c.dir || ''),
      commit: String(c.commit || ''),
      version: String(c.version || ''),
      icon: String(c.icon || ''),
    })
  if (transport === 'stdio') {
    out.command = String(c.command || '').trim()
    out.args = Array.isArray(c.args)
      ? c.args.map(String)
      : String(c.args || '').trim()
        ? String(c.args)
            .match(/"[^"]*"|'[^']*'|\S+/g)
            .map((a) => a.replace(/^["']|["']$/g, ''))
        : []
    out.env =
      c.env && typeof c.env === 'object'
        ? Object.fromEntries(Object.entries(c.env).map(([k, v]) => [String(k), String(v)]))
        : {}
    out.cwd = String(c.cwd || '').trim()
    if (!out.command) throw new Error('a stdio server needs a command (for example npx)')
  } else {
    out.url = String(c.url || '').trim()
    if (!/^https?:\/\//i.test(out.url))
      throw new Error('an HTTP server needs its address, starting with http:// or https://')
    out.headers =
      c.headers && typeof c.headers === 'object'
        ? Object.fromEntries(Object.entries(c.headers).map(([k, v]) => [String(k), String(v)]))
        : {}
  }
  return out
}

// a Claude Desktop / Claude Code style block -> server configs
export function parseImport(text) {
  let j
  try {
    j = typeof text === 'string' ? JSON.parse(text) : text
  } catch {
    throw new Error('that is not JSON')
  }
  const map = j.mcpServers || j.servers || j
  if (!map || typeof map !== 'object' || Array.isArray(map))
    throw new Error('expected { "mcpServers": { "name": { ... } } }')
  return Object.entries(map).map(([name, c]) =>
    clean({
      ...c,
      name,
      transport: c.type === 'sse' ? 'sse' : c.type === 'http' || c.type === 'streamable-http' ? 'http' : c.transport,
    }),
  )
}

// ── one live connection ──
export class Connection {
  constructor(cfg, onChange) {
    this.onZod = null
    this.cfg = cfg
    this.onChange = onChange
    this.status = 'disconnected'
    this.error = ''
    this.tools = []
    this.stderr = []
    this.pending = new Map()
    this.nextId = 1
    this.serverInfo = null
  }

  async connect() {
    this.status = 'connecting'
    this.error = ''
    this.onChange()
    try {
      if (this.cfg.transport === 'stdio') await this.openStdio()
      else if (this.cfg.transport === 'sse') await this.openSse()
      const init = await this.request(
        'initialize',
        { protocolVersion: PROTOCOL, capabilities: clientCaps(), clientInfo: CLIENT },
        30000,
      )
      this.serverInfo = init?.serverInfo ? init.serverInfo : null
      this.instructions = init?.instructions ? String(init.instructions).slice(0, 2000) : ''
      await this.notify('notifications/initialized', {})
      await this.refreshTools()
      this.status = 'connected'
      log.info('connected', { server: this.cfg.name, tools: this.tools.length })
    } catch (e) {
      this.status = 'error'
      this.error = String(e?.message || e).slice(0, 400)
      log.warn('could not connect', { server: this.cfg.name, error: this.error })
      this.close(true)
    }
    this.onChange()
  }

  async refreshTools() {
    const all = []
    let cursor
    for (let page = 0; page < 20; page++) {
      const r = await this.request('tools/list', cursor ? { cursor } : {}, 30000)
      all.push(...(r?.tools || []))
      cursor = r?.nextCursor
      if (!cursor) break
    }
    this.tools = all.map((t) => ({
      name: t.name,
      description: String(t.description || '').slice(0, 1200),
      inputSchema:
        t.inputSchema && typeof t.inputSchema === 'object' ? t.inputSchema : { type: 'object', properties: {} },
      annotations: t.annotations || {},
      _meta: t._meta || {},
    }))
  }

  callTool(name, args, signal, meta) {
    return this.request('tools/call', { name, arguments: args || {}, ...(meta ? { _meta: meta } : {}) }, 120000, signal)
  }

  // ── transports ──
  openStdio() {
    const { command, args = [], env = {}, cwd } = this.cfg
    // On Windows cmd.exe splits a program path at its spaces: quote the program and its arguments for the shell
    const shell = process.platform === 'win32'
    const quote = (s) => (shell && /[\s"]/.test(s) && !/^".*"$/.test(s) ? `"${s}"` : s)
    return new Promise((resolve, reject) => {
      let child
      try {
        child = spawn(quote(command), args.map(quote), {
          env: { ...process.env, ...env },
          cwd: cwd || undefined,
          stdio: ['pipe', 'pipe', 'pipe'],
          shell,
        })
      } catch (e) {
        reject(e)
        return
      }
      this.child = child
      let buf = ''
      child.stdout.on('data', (d) => {
        buf += d.toString('utf8')
        let i
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim()
          buf = buf.slice(i + 1)
          if (line) this.receive(line)
        }
      })
      child.stderr.on('data', (d) => {
        this.stderr.push(...d.toString('utf8').split('\n').filter(Boolean))
        if (this.stderr.length > 40) this.stderr.splice(0, this.stderr.length - 40)
      })
      child.on('error', (e) => {
        reject(new Error(`could not start "${command}": ${e.message}`))
        this.fail(e)
      })
      child.on('exit', (code) => {
        const why = `the server stopped (exit ${code})${this.stderr.length ? `: ${this.stderr.slice(-3).join(' | ').slice(0, 300)}` : ''}`
        this.fail(new Error(why))
        if (this.status === 'connected') {
          this.status = 'error'
          this.error = why
          this.onChange()
        }
      })
      child.on('spawn', () => resolve())
    })
  }

  async openSse() {
    const ctrl = new AbortController()
    this.sseCtrl = ctrl
    const r = await fetch(this.cfg.url, {
      headers: { accept: 'text/event-stream', ...(this.cfg.headers || {}) },
      signal: ctrl.signal,
    })
    if (!r.ok || !r.body) throw new Error(`the server answered ${r.status}`)
    let endpointReady
    const endpoint = new Promise((res, rej) => {
      endpointReady = res
      setTimeout(() => rej(new Error('the server never said where to send messages')), 15000)
    })
    void (async () => {
      try {
        for await (const ev of readSse(r.body)) {
          if (ev.event === 'endpoint') endpointReady(new URL(ev.data.trim(), this.cfg.url).href)
          else if (ev.data) this.receive(ev.data)
        }
      } catch (e) {
        if (!ctrl.signal.aborted) this.fail(e)
      }
      if (this.status === 'connected') {
        this.status = 'error'
        this.error = 'the event stream closed'
        this.onChange()
      }
    })()
    this.postUrl = await endpoint
  }

  async send(msg) {
    if (this.cfg.transport === 'stdio') {
      if (!this.child || this.child.killed) throw new Error('the server is not running')
      this.child.stdin.write(`${JSON.stringify(msg)}\n`)
      return
    }
    const url = this.cfg.transport === 'sse' ? this.postUrl : this.cfg.url
    const headers = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(this.cfg.headers || {}),
    }
    if (this.sessionId) headers['mcp-session-id'] = this.sessionId
    if (this.cfg.transport === 'http' && this.protocolSet) headers['mcp-protocol-version'] = PROTOCOL
    const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(msg) })
    const sid = r.headers.get('mcp-session-id')
    if (sid) this.sessionId = sid
    if (msg.method === 'initialize') this.protocolSet = true
    if (r.status === 401 || r.status === 403)
      throw new Error(`the server wants sign-in (${r.status}): add an Authorization header with your token`)
    if (!r.ok && r.status !== 202)
      throw new Error(`the server answered ${r.status}: ${(await r.text().catch(() => '')).slice(0, 200)}`)
    if (this.cfg.transport === 'sse' || r.status === 202 || msg.id == null) return
    const type = r.headers.get('content-type') || ''
    if (type.includes('text/event-stream')) {
      for await (const ev of readSse(r.body)) if (ev.data) this.receive(ev.data)
    } else {
      const t = await r.text()
      if (t.trim()) this.receive(t)
    }
  }

  receive(line) {
    let msg
    try {
      msg = JSON.parse(line)
    } catch {
      return
    }
    for (const m of Array.isArray(msg) ? msg : [msg]) {
      if (m.id != null && (m.result !== undefined || m.error) && this.pending.has(m.id)) {
        const p = this.pending.get(m.id)
        this.pending.delete(m.id)
        if (m.error) p.reject(new Error(m.error.message || `MCP error ${m.error.code}`))
        else p.resolve(m.result)
      } else if (m.method && m.id != null) {
        // the server asks us something: answer what a plain client can (ping, roots), refuse the rest
        const reply =
          m.method === 'ping'
            ? { jsonrpc: '2.0', id: m.id, result: {} }
            : m.method === 'roots/list'
              ? { jsonrpc: '2.0', id: m.id, result: { roots: [] } }
              : { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'not supported by Zod' } }
        this.send(reply).catch(() => {})
      } else if (m.method === 'notifications/zod') {
        // a connector run by Zod's own host tells the open windows something (a page to refresh, a state change)
        try {
          this.onZod?.(m.params || {})
        } catch (e) {
          log.warn('zod notification failed', { error: String(e) })
        }
      } else if (m.method === 'notifications/tools/list_changed') {
        this.refreshTools()
          .then(() => this.onChange())
          .catch(() => {})
      }
    }
  }

  request(method, params, timeoutMs = 30000, signal) {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`${method} took too long (${Math.round(timeoutMs / 1000)}s)`))
      }, timeoutMs)
      const done = (fn) => (v) => {
        clearTimeout(timer)
        fn(v)
      }
      this.pending.set(id, { resolve: done(resolve), reject: done(reject) })
      if (signal)
        signal.addEventListener(
          'abort',
          () => {
            if (this.pending.has(id)) {
              this.pending.delete(id)
              clearTimeout(timer)
              reject(new Error('stopped'))
              this.notify('notifications/cancelled', { requestId: id, reason: 'stopped' }).catch(() => {})
            }
          },
          { once: true },
        )
      this.send({ jsonrpc: '2.0', id, method, params }).catch((e) => {
        if (this.pending.has(id)) {
          this.pending.delete(id)
          clearTimeout(timer)
          reject(e)
        }
      })
    })
  }
  notify(method, params) {
    return this.send({ jsonrpc: '2.0', method, params })
  }

  fail(e) {
    for (const p of this.pending.values()) p.reject(e)
    this.pending.clear()
  }
  close(keepStatus = false) {
    this.fail(new Error('disconnected'))
    try {
      this.child?.kill()
    } catch {}
    try {
      this.sseCtrl?.abort()
    } catch {}
    if (this.cfg.transport === 'http' && this.sessionId)
      fetch(this.cfg.url, {
        method: 'DELETE',
        headers: { 'mcp-session-id': this.sessionId, ...(this.cfg.headers || {}) },
      }).catch(() => {})
    this.child = null
    this.sessionId = null
    this.protocolSet = false
    if (!keepStatus) {
      this.status = 'disconnected'
      this.tools = []
    }
  }
}

async function* readSse(body) {
  const dec = new TextDecoder()
  let buf = ''
  for await (const chunk of body) {
    buf += dec.decode(chunk, { stream: true }).replace(/\r\n/g, '\n')
    let i
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const raw = buf.slice(0, i)
      buf = buf.slice(i + 2)
      const ev = { event: 'message', data: '' }
      for (const l of raw.split('\n')) {
        if (l.startsWith('event:')) ev.event = l.slice(6).trim()
        else if (l.startsWith('data:')) ev.data += (ev.data ? '\n' : '') + l.slice(5).replace(/^ /, '')
      }
      yield ev
    }
  }
}

// ── the manager ──
// The connections: their config, their programs.
const connState = once(() => ({ conns: new Map(), started: false }))
export const conns = {
  get: (id) => connState().conns.get(id),
  set: (id, k) => connState().conns.set(id, k),
  delete: (id) => connState().conns.delete(id),
  values: () => connState().conns.values(),
  clear: () => connState().conns.clear(),
  [Symbol.iterator]: () => connState().conns[Symbol.iterator](),
} // id -> Connection
const listeners = new Set()
export const onMcpChange = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
const changed = () => {
  for (const fn of listeners) {
    try {
      fn()
    } catch (e) {
      log.warn('listener failed', { error: String(e) })
    }
  }
}

export function mcpStatus() {
  return listConfigs().map((c) => {
    const k = conns.get(c.id)
    return {
      ...c,
      env: c.env ? Object.fromEntries(Object.keys(c.env).map((x) => [x, '••••'])) : undefined,
      headers: c.headers ? Object.fromEntries(Object.keys(c.headers).map((x) => [x, '••••'])) : undefined,
      status: k ? k.status : 'disconnected',
      error: k ? k.error : '',
      serverInfo: k?.serverInfo,
      instructions: k ? k.instructions || '' : '',
      tools: k
        ? k.tools.map((t) => ({
            name: t.name,
            agentName: toolNameFor(c.id, t.name),
            description: t.description,
            readOnly: !!t.annotations?.readOnlyHint,
            policy: c.toolPolicy?.[t.name] || '',
          }))
        : [],
      stderr: k ? k.stderr.slice(-8) : [],
    }
  })
}

export async function connectServer(id) {
  const cfg = listConfigs().find((c) => c.id === id)
  if (!cfg) throw new Error(`no MCP server "${id}"`)
  const old = conns.get(id)
  if (old) old.close()
  const k = new Connection(cfg, changed)
  conns.set(id, k)
  await k.connect()
  return k
}
export function disconnectServer(id) {
  const k = conns.get(id)
  if (k) {
    k.close()
    conns.delete(id)
  }
  changed()
}

export async function saveServer(input, { replaceId } = {}) {
  const cfg = clean(input)
  const list = listConfigs()
  const prev = list.find((c) => c.id === (replaceId || cfg.id))
  // a saved secret shown masked ("••••") keeps its saved value
  for (const f of ['env', 'headers'])
    if (cfg[f] && prev?.[f])
      for (const [k, v] of Object.entries(cfg[f])) if (/^•+$/.test(v) && prev[f][k] != null) cfg[f][k] = prev[f][k]
  if (!replaceId && list.some((c) => c.id === cfg.id)) {
    let n = 2
    while (list.some((c) => c.id === `${cfg.id}_${n}`)) n++
    cfg.id = `${cfg.id}_${n}`
  }
  const next = list.filter((c) => c.id !== (replaceId || cfg.id)).concat(cfg)
  saveConfigs(next)
  if (replaceId && replaceId !== cfg.id) disconnectServer(replaceId)
  if (cfg.enabled) await connectServer(cfg.id)
  else disconnectServer(cfg.id)
  return cfg
}
export function updateFlags(id, { enabled, trust }) {
  const list = listConfigs()
  const c = list.find((x) => x.id === id)
  if (!c) throw new Error(`no MCP server "${id}"`)
  if (enabled !== undefined) c.enabled = !!enabled
  if (trust !== undefined) c.trust = !!trust
  saveConfigs(list)
  const k = conns.get(id)
  if (k) k.cfg = { ...k.cfg, trust: c.trust, enabled: c.enabled }
  if (enabled === false) disconnectServer(id)
  else if (enabled === true && k?.status !== 'connected') connectServer(id).catch(() => {})
  changed()
  return c
}
// per-tool permission: { toolName: 'off' | 'ask' | 'allow' } (a tool not named keeps its default: a read-only one runs, any other asks unless the server is trusted)
export function setToolPolicy(id, policy) {
  const list = listConfigs()
  const c = list.find((x) => x.id === id)
  if (!c) throw new Error(`no MCP server "${id}"`)
  const next = { ...(c.toolPolicy || {}) }
  for (const [k, v] of Object.entries(policy || {})) {
    if (['off', 'ask', 'allow'].includes(v)) next[k] = v
    else delete next[k]
  }
  c.toolPolicy = next
  saveConfigs(list)
  const k = conns.get(id)
  if (k) k.cfg = { ...k.cfg, toolPolicy: next }
  changed()
  return c
}
// What an online server offers, without adding it: connect, read the tool list, hang up. Only for a web address that wants no key (a program
// would have to be downloaded and run to be asked, and that is for the person to decide by adding it).
export async function probeTools({ transport = 'http', url = '', headers = {} } = {}) {
  const cfg = clean({ name: 'probe', transport: transport === 'sse' ? 'sse' : 'http', url, headers })
  const k = new Connection(cfg, () => {})
  try {
    await Promise.race([
      k.connect(),
      new Promise((_, rej) => setTimeout(() => rej(new Error('it did not answer in time')), 12000)),
    ])
    return (k.tools || []).map((t) => ({
      name: t.name,
      description: String(t.description || '')
        .split('\n')[0]
        .slice(0, 220),
      readOnly: !!t.annotations?.readOnlyHint,
    }))
  } finally {
    try {
      k.close()
    } catch {
      /* already closed */
    }
  }
}
export function removeServer(id) {
  disconnectServer(id)
  saveConfigs(listConfigs().filter((c) => c.id !== id))
  changed()
}

export function startMcp() {
  const v = connState()
  if (v.started) return
  v.started = true
  for (const c of listConfigs()) if (c.enabled) connectServer(c.id).catch(() => {})
}
export function stopMcp() {
  for (const k of conns.values()) k.close()
  conns.clear()
  connState().started = false
}

// every tool of every connected server, as { server, cfg, tool, agentName }
export function connectedTools() {
  const out = []
  for (const [id, k] of conns)
    if (k.status === 'connected')
      for (const t of k.tools)
        if (k.cfg.toolPolicy?.[t.name] !== 'off' && uiOfTool(t).model)
          out.push({
            server: id,
            serverName: k.cfg.name,
            trust: !!k.cfg.trust,
            policy: k.cfg.toolPolicy?.[t.name] || '',
            tool: t,
            agentName: toolNameFor(id, t.name),
          })
  return out
}
export function serverOfTool(agentName) {
  return connectedTools().find((x) => x.agentName === agentName) || null
}

// MCP result -> plain text for the model (+ isError)
export function resultText(r) {
  const parts = []
  for (const c of r?.content || []) {
    if (c.type === 'text') parts.push(c.text)
    else if (c.type === 'image')
      parts.push(`[image ${c.mimeType || ''}, ${Math.round((String(c.data || '').length * 0.75) / 1024)} KB]`)
    else if (c.type === 'resource')
      parts.push(c.resource?.text ? c.resource.text : `[resource ${c.resource?.uri || ''}]`)
    else if (c.type === 'resource_link') parts.push(`[link ${c.name || ''} ${c.uri || ''}]`)
  }
  if (!parts.length && r && r.structuredContent) parts.push(JSON.stringify(r.structuredContent))
  return { text: parts.join('\n\n') || '(no output)', isError: !!r?.isError }
}

export async function callMcpTool(agentName, args, signal) {
  const hit = serverOfTool(agentName)
  if (!hit) throw new Error('that MCP tool is not connected any more')
  const k = conns.get(hit.server)
  return resultText(await k.callTool(hit.tool.name, args, signal))
}
