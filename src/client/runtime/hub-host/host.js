// The hub as a daemon's sidecar: createBrowserHub on a disk folder, with the owner's requests, the event stream and the step API for third-party callers behind one small interface
// (`call`), which server.js puts on HTTP. Nothing here is browser-bound; the daemon starts it with Bun (`zod-daemon runtime install`) and proxies the page's calls to it.
// One hub per folder: the daemon starts one, and a lock file in the folder says so.
import { createBrowserHub } from '../browser-hub/index.js'
import { createFileStore } from '../browser-hub/store.js'
import { diskAdapter, fileSecrets } from './disk-store.js'
import { createListener } from './listener.js'
import { createSteps } from './steps.js'

/**
 * @param {{ dir: string, secretsFile: string, daemon?: { url: string, token: string }, fetchImpl?: any, version?: string, waitMs?: number, notify?: (title: string, body: string) => void }} o
 * `dir` is the daemon's hub/files folder; `daemon` is how the hub's tool calls reach the daemon (its MCP endpoint).
 */
export function createHubHost({ dir, secretsFile, daemon, fetchImpl, version = '0.0.0', waitMs, notify = () => {} }) {
  void notify
  const fixed = daemon?.url && daemon?.token ? { daemon: JSON.stringify({ url: daemon.url, token: daemon.token }) } : {}
  const secrets = fileSecrets(secretsFile, fixed)
  // the site the page was loaded from (the page says so in each call): the hub's relative addresses (the wallpaper list) are read from there
  let site = ''
  const real = fetchImpl || ((url, init) => fetch(url, init))
  const siteFetch = (url, init) =>
    real(site && typeof url === 'string' && !/^[a-z][a-z0-9+.-]*:/i.test(url) ? new URL(url, site).href : url, init)
  let hubRef = null
  const listener = createListener({
    waitMs,
    getSettings: () => hubRef?.settings() || {},
    changed: () => hubRef?.emit('', { kind: 'state_patch', patch: { listener: listener.status() } }), // the window says who is answering
    notify: (text) => void hubRef?.notes.add({ id: `listen-${Date.now()}`, kind: 'info', title: text }).catch(() => {}),
  })
  const hub = createBrowserHub({
    listener,
    files: createFileStore(diskAdapter(dir)),
    secrets,
    fetchImpl: siteFetch,
    version,
    applyUpdate: async () => {}, // the daemon updates itself and the page updates from the site
    raise: notify,
  })
  hubRef = hub
  const listeners = new Set() // the owner's windows (server-sent streams)
  hub.sockets.add({
    deliver: (text) => {
      for (const f of listeners) f(text)
    },
  })
  const steps = createSteps({ hub, windowOpen: () => listeners.size > 0, waitMs })

  /** A window listens to the hub's events; returns what stops it. */
  const listen = (f) => {
    listeners.add(f)
    return () => listeners.delete(f)
  }

  /**
   * One call from the daemon. `caller` is set by the daemon, never by the page or the client: { kind: 'owner' } for the person's own window, { kind: 'mcp', session, client } for a
   * third party. A third party reaches only the step API.
   */
  async function step(req, caller) {
    if (caller?.kind !== 'mcp' || !caller.session)
      return { status: 403, json: { ok: false, error: 'a step needs a caller session' } }
    const who = { session: String(caller.session), client: String(caller.client || '') }
    const b = req.body || {}
    const run = {
      listen: async () => {
        await hub.refresh() // the owner may have switched listening off since
        return listener.poll({ ...who, answer: b.answer, stop: !!b.stop })
      },
      start: () => steps.start({ ...who, task: b.task, tools: b.tools }),
      next: () => steps.next({ ...who, run: b.run, answer: b.answer }),
      stop: async () => steps.stop({ ...who, run: b.run }),
    }[req.step]
    return { status: 200, json: run ? await run() : { ok: false, error: 'no such step' } }
  }

  async function call(req) {
    const caller = req?.caller
    if (req?.op === 'step') return step(req, caller)
    if (caller?.kind !== 'owner' && !(caller?.kind === 'mcp' && caller.session))
      return { status: 403, json: { ok: false, error: 'no caller: the daemon says who asks' } } // (an owner, or a third-party agent: both may do what the person can)
    if (/^https?:\/\//.test(String(req.site || ''))) site = String(req.site)
    return hub.handle(
      String(req.method || 'GET'),
      String(req.path || '/'),
      String(req.search || ''),
      String(req.body ?? ''),
      caller,
    )
  }

  // what the page used to do for the hub: pull the daemon's routine runs now and then
  const pull = () => void hub.routines.pullRuns().catch(() => {})
  const timers = [setInterval(pull, 60000), setTimeout(pull, 2000)]
  for (const t of timers) t.unref?.()
  const close = () => {
    for (const t of timers) clearInterval(t)
  }

  return { close, call, listen, hub, steps, ready: () => hub.refresh() }
}
