// The hub in a worker: the same createBrowserHub, off the page's thread. A run that lives in the page is slowed whenever the tab is hidden (the browser throttles
// a hidden page's timers and work); a worker is not. The page keeps what only a page can do: the secrets in localStorage, the desktop notification, the reload
// for an update. Messages: init -> ready; req -> res; pair -> res; visible; and from here: event, secret, notify, applyUpdate.
import { createDaemonBacked } from './daemon-backed.js'
import { createBrowserHub } from './index.js'
import { createFileStore, idbAdapter, memoryAdapter } from './store.js'

const post = (m) => self.postMessage(m)
let hub = null
let hidden = false
const life = new AbortController() // 'stop' ends the update timer

let backed = null

async function boot(m) {
  let legacy
  try {
    legacy = typeof indexedDB === 'undefined' ? memoryAdapter() : idbAdapter()
  } catch {
    legacy = memoryAdapter()
  }
  // the daemon holds the files and the model keys; the browser's own store is only emptied into it (daemon-backed.js)
  backed = createDaemonBacked({
    legacy,
    initial: m.secrets,
    persistSecret: (k, v) => post({ t: 'secret', k, v }),
    getApi: () => (hub?.link.paired() ? (method, path, body) => hub.link.api(method, path, body, true) : null),
    emit: (e) => hub?.emit('', e),
  })
  hub = createBrowserHub({
    files: createFileStore(backed.adapter),
    secrets: backed.secrets,
    syncStatus: backed.status,
    fetchImpl: (url, init) => fetch(url, init),
    libraryUrl: m.libraryUrl,
    version: m.version,
    build: m.build,
    versionUrl: m.versionUrl,
    origin: m.origin,
    applyUpdate: async () => post({ t: 'applyUpdate' }),
    raise: (title, body) => post({ t: 'notify', title, body }),
  })
  await backed.start()
  await hub.refresh()
  hub.sockets.add({ deliver: (data) => post({ t: 'event', data }) })
  // a tab nobody is looking at, with no chat answering, updates itself quietly
  const timer = setInterval(
    async () => {
      await hub.updater.check()
      if (hub.updater.available() && hidden && !hub.runner.running().length) void hub.updater.apply()
    },
    10 * 60 * 1000,
  )
  life.signal.addEventListener('abort', () => clearInterval(timer))
  void hub.routines.pullRuns()
}

self.onmessage = async ({ data: m }) => {
  try {
    if (m.t === 'init') {
      await boot(m)
      post({ t: 'ready' })
    } else if (m.t === 'req') post({ t: 'res', id: m.id, r: await hub.handle(m.method, m.path, m.search, m.body) })
    else if (m.t === 'pair') post({ t: 'res', id: m.id, r: await hub.link.pair(m.code, m.daemon, m.remote) })
    else if (m.t === 'daemon') void backed?.onEvent(m.name, m.data)
    else if (m.t === 'stop') life.abort()
    else if (m.t === 'visible') {
      hidden = !m.visible
      if (m.visible) {
        void hub.updater.check()
        void hub.routines.pullRuns()
      }
    }
  } catch (e) {
    const error = String(e?.message || e)
    if (m.t === 'init') post({ t: 'fatal', error })
    else post({ t: 'res', id: m.id, r: { status: 500, json: { ok: false, error } } })
  }
}
