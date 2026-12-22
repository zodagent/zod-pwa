// Connectors (other MCP servers the person adds): the Zod daemon starts and speaks to them, so the browser only lists, connects and disconnects them
// through the daemon's admin API. Their tools then come to the chat as daemon tools named <connector>__<tool>.
const NEEDS_DAEMON =
  'Connectors run on the Zod daemon. Install it from https://www.zodagent.com/resources/download and pair it in Settings.'

export function createConnectors({ link }) {
  const ask = async (method, path, body) => {
    if (!link.paired()) return { ok: true, servers: [], catalog: [] }
    try {
      return await link.api(method, path, body)
    } catch (e) {
      return { ok: false, error: String(e?.message || e), servers: [], catalog: [] }
    }
  }
  return {
    async list() {
      const r = await ask('GET', '/api/daemon/connectors')
      return { ok: r.ok !== false, servers: r.servers || [], wasOff: [] }
    },
    async catalog() {
      const r = await ask('GET', '/api/daemon/connectors')
      return { ok: r.ok !== false, mcp: r.catalog || [], apps: [] }
    },
    /** connect | disconnect one connector (a custom one may carry { command, args, env, name }). */
    async op(id, act, body = {}) {
      if (!link.paired()) return { ok: false, error: NEEDS_DAEMON }
      const r = await ask('POST', `/api/daemon/connectors/${act}`, { ...body, id })
      if (r.ok) link.dropToolCache?.()
      return r
    },
  }
}
