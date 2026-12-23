// zod_status: everything the decision model (or the person, asking in words) may want to know about the state of Zod, in one tool call: the app, the
// model that is linked, the daemon, Chrome's extension, the routines and what is running now, the connectors, the notes kept and the chats.
import { decisionOf, providerOf } from './provider.js'

export const STATUS_PARTS = ['all', 'app', 'model', 'daemon', 'extension', 'routines', 'connectors', 'agents', 'memory']

export function createStatus({
  link,
  routines,
  connectors,
  agents = async () => [],
  updater,
  files,
  getSettings,
  getKey,
  version,
  ui = () => ({}),
}) {
  const count = async (dir, ext) => (await files.list(dir)).filter((e) => !e.dir && e.name.endsWith(ext)).length

  async function app() {
    const s = getSettings()
    const u = updater.status()
    return {
      version,
      mode: s.planMode ? 'plan (no tools)' : s.yolo ? 'auto (runs without asking)' : 'ask first',
      update: u.state === 'available' ? `version ${u.info?.version} is ready` : 'up to date',
      chats: await count('chats', '.md'),
      window: ui(), // what the window says it shows
    }
  }
  function model() {
    const s = getSettings()
    const p = providerOf(s, getKey('llmApiKey'))
    const d = decisionOf(s, getKey)
    return {
      chatModel: p.ready ? { ready: true, model: p.model, address: p.base } : { ready: false, why: p.reason },
      decisionModel: d?.ready
        ? { ready: true, model: d.model, address: d.base }
        : { ready: false, note: 'none: the chat model decides (an OpenRouter key gives Jev by default)' },
    }
  }
  async function daemon() {
    const st = await link.status()
    if (!st.running)
      return {
        running: false,
        paired: false,
        hint: 'The Zod daemon is not running on this computer, or this page cannot see it.',
      }
    if (!st.paired)
      return {
        running: true,
        paired: false,
        version: st.version,
        hint: 'It is running but this browser is not paired: type the code from zod-daemon pair in Settings.',
      }
    return {
      running: true,
      paired: true,
      version: st.version,
      port: st.port,
      toolsPaused: !!st.paused,
      uptime: st.uptime,
      extension: st.extension || { connected: false },
    }
  }
  async function extension() {
    const d = await daemon()
    if (!d.paired) return { connected: false, hint: 'Pair the daemon first; the Chrome extension connects to it.' }
    return d.extension?.connected
      ? { connected: true, version: d.extension.version }
      : {
          connected: false,
          hint: 'Install the Zod Chrome extension and keep Chrome open: it pairs with the daemon by itself.',
        }
  }
  async function routinesStatus() {
    const mine = await routines.list()
    let running = []
    let daemonTasks = null
    if (link.paired()) {
      try {
        const r = await link.api('GET', '/api/daemon/tasks')
        daemonTasks = r.tasks || []
        running = daemonTasks.filter((t) => t.running).map((t) => t.name)
      } catch {
        daemonTasks = null
      }
    }
    return {
      total: mine.length,
      on: mine.filter((r) => r.on).length,
      runningNow: running,
      routines: mine.map((r) => ({
        id: r.id,
        on: r.on,
        when: r.when,
        last: r.last,
        runningNow: running.includes(r.id),
      })),
      daemonKnows: daemonTasks ? daemonTasks.length : 'daemon not paired',
    }
  }
  async function connectorsStatus() {
    const c = await connectors.list()
    return {
      paired: link.paired(),
      connected: c.servers
        .filter((s) => s.status === 'connected')
        .map((s) => ({ id: s.id, tools: (s.tools || []).length })),
      notConnected: c.servers
        .filter((s) => s.status !== 'connected')
        .map((s) => ({ id: s.id, status: s.status, error: s.error })),
    }
  }
  async function memory() {
    return { notes: await count('memory', '.md'), journals: await count('journal', '.md') }
  }
  const agentsStatus = async () => {
    const list = await agents()
    return { working: list.filter((a) => a.state === 'working').length, agents: list.slice(-10) }
  }
  const parts = {
    app,
    model: async () => model(),
    daemon,
    extension,
    routines: routinesStatus,
    connectors: connectorsStatus,
    agents: agentsStatus,
    memory,
  }

  /** The status of one part (or all): an object, never throws. */
  return async function status(part = 'all') {
    const want = part === 'all' || !(part in parts) ? Object.keys(parts) : [part]
    const out = {}
    for (const k of want) {
      try {
        out[k] = await parts[k]()
      } catch (e) {
        out[k] = { error: String(e?.message || e) }
      }
    }
    return out
  }
}
