// The link from the web app to the Zod daemon on this computer. The daemon gives the app what a browser tab cannot: your own Chrome, your files, a
// terminal, routines that run when the app is closed. The app finds it on 127.0.0.1 (ports 8780-8789), trades a one-time code for access (the code
// comes from `zod-daemon pair`, or from the link `zod-daemon open` prints), and keeps that access in this browser only.

const PORTS = [8780, 8781, 8782, 8783, 8784, 8785, 8786, 8787, 8788, 8789]
const base = (port) => `http://127.0.0.1:${port}`

export function createDaemonLink({ store, fetchImpl = (url, init = undefined) => fetch(url, init), ports = PORTS }) {
  const read = () => {
    try {
      const c = JSON.parse(store.get('daemon') || 'null')
      return c?.port && c?.token ? c : null
    } catch {
      return null
    }
  }
  let conn = read()
  let toolCache = null

  async function hello(port) {
    try {
      const r = await fetchImpl(`${base(port)}/api/browser/hello`, { signal: AbortSignal.timeout(1500) })
      const j = await r.json()
      return j?.daemon ? j : null
    } catch {
      return null
    }
  }

  /** A daemon that answers on this computer: the one we know first, then the others at once. */
  async function discover(prefer = conn?.port) {
    const order = [...new Set([prefer, ...ports].filter(Boolean))]
    if (prefer) {
      const h = await hello(prefer)
      if (h) return { port: prefer, hello: h }
    }
    const found = await Promise.all(
      order.filter((p) => p !== prefer).map(async (p) => ({ port: p, hello: await hello(p) })),
    )
    return found.find((f) => f.hello) || null
  }

  const forget = () => {
    conn = null
    toolCache = null
    store.set('daemon', '')
  }

  async function pair(code, portHint) {
    const found = await discover(Number(portHint) || undefined)
    if (!found)
      return {
        ok: false,
        error:
          'No daemon answers on this computer. Install it from the download page, or start it with: zod-daemon start',
      }
    let j
    try {
      const r = await fetchImpl(`${base(found.port)}/api/pair`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: String(code || '').trim() }),
      })
      j = await r.json()
    } catch {
      return { ok: false, error: 'The daemon did not answer the pairing.' }
    }
    if (!j?.ok || !j.token)
      return { ok: false, error: j?.error || 'That code did not work: run zod-daemon pair for a new one.' }
    conn = { port: found.port, token: j.token }
    store.set('daemon', JSON.stringify(conn))
    toolCache = null
    return { ok: true, port: found.port }
  }

  async function api(method, path, body, withStatus = false) {
    if (!conn) throw new Error('not paired with the daemon')
    const send = (port) =>
      fetchImpl(`${base(port)}${path}`, {
        method,
        headers: { authorization: `Bearer ${conn.token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      })
    const gone = () => new Error('the daemon is not answering (is it running? zod-daemon start)')
    let r
    try {
      r = await send(conn.port)
    } catch {
      // Nothing answers on the port this browser remembers: the daemon may have started on another one (a restart, another copy holding the port).
      // Look for it, keep the port it is on, and ask once more. A daemon with another token still says 401 below, and the person pairs again.
      const found = await discover(null)
      if (!found || found.port === conn.port) throw gone()
      conn = { ...conn, port: found.port }
      store.set('daemon', JSON.stringify(conn))
      toolCache = null
      try {
        r = await send(conn.port)
      } catch {
        throw gone()
      }
    }
    if (r.status === 401 || r.status === 403) {
      forget()
      throw new Error('the daemon did not accept this browser any more: pair again')
    }
    // withStatus: { status, json } (json is null when the body is not JSON), for a caller that tells "this daemon has no such route" (404) from a failure
    if (withStatus) return { status: r.status, json: await r.json().catch(() => null) }
    return r.json()
  }

  async function mcp(method, params) {
    const msg = await api('POST', '/mcp', { jsonrpc: '2.0', id: Date.now(), method, params })
    if (msg?.error) throw new Error(msg.error.message || 'the daemon refused')
    return msg?.result
  }

  return {
    paired: () => !!conn,
    port: () => conn?.port || 0,
    discover,
    pair,
    unlink: forget,
    /** Forget the tool list, so a connector just started shows its tools at once. */
    dropToolCache() {
      toolCache = null
    },
    api,
    /** What this browser knows about the daemon: { running, paired, ... } (never throws). */
    async status() {
      const found = await discover()
      if (!found) return { running: false, paired: !!conn }
      if (!conn) return { running: true, paired: false, version: found.hello.version, port: found.port }
      try {
        const s = await api('GET', '/api/daemon/status')
        return { ...s, running: true, paired: true }
      } catch {
        return { running: true, paired: !!conn, version: found.hello.version, port: found.port }
      }
    },
    /** The daemon's tools as the MCP list ([{ name, description, inputSchema }]), kept for a minute. */
    async tools() {
      if (!conn) return []
      if (toolCache && Date.now() - toolCache.at < 60000) return toolCache.list
      try {
        const list = (await mcp('tools/list'))?.tools || []
        toolCache = { at: Date.now(), list }
        return list
      } catch {
        return []
      }
    },
    /** One tool call: { ok, text, image? }. A tool that fails comes back as ok: false with its words; a daemon that is gone throws. */
    async call(name, args = {}) {
      const r = await mcp('tools/call', { name, arguments: args })
      const content = r?.content || []
      const text = content
        .filter((c) => c.type === 'text')
        .map((c) => c.text)
        .join('\n')
      const image = content.find((c) => c.type === 'image')
      return {
        ok: !r?.isError,
        text,
        ...(image ? { image: `data:${image.mimeType || 'image/jpeg'};base64,${image.data}` } : {}),
      }
    },
  }
}
