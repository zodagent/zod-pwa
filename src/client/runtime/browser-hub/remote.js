// The page's end of the hub worker (worker.js): the same few things the page needs from a hub (handle a request, the chat events, pair the daemon), over
// messages. Rejects when the worker cannot start, so the page can run the hub itself as before.
export function connectWorker({ url, init, onSecret, onApplyUpdate, onNotify, timeoutMs = 15000 }) {
  return new Promise((resolve, reject) => {
    let worker
    try {
      worker = new Worker(url, { type: 'module' })
    } catch (e) {
      reject(e)
      return
    }
    const sockets = new Set()
    const waiting = new Map()
    let n = 0
    let up = false
    const failAll = (error) => {
      for (const done of waiting.values()) done({ status: 500, json: { ok: false, error } })
      waiting.clear()
    }
    const call = (msg) =>
      new Promise((done) => {
        const id = ++n
        waiting.set(id, done)
        worker.postMessage({ ...msg, id })
      })
    const hub = {
      worker,
      sockets,
      handle: (method, path, search, body) => call({ t: 'req', method, path, search, body }),
      link: { pair: (code, daemon, remote) => call({ t: 'pair', code, daemon, remote }) },
      visible: (visible) => worker.postMessage({ t: 'visible', visible }),
      daemonEvent: (name, data) => worker.postMessage({ t: 'daemon', name, data }),
      stop: () => {
        worker.postMessage({ t: 'stop' })
        worker.terminate()
      },
    }
    const timer = setTimeout(() => {
      worker.terminate()
      reject(new Error('the hub worker did not start'))
    }, timeoutMs)
    const handlers = {
      ready: () => {
        up = true
        clearTimeout(timer)
        resolve(hub)
      },
      fatal: (m) => {
        clearTimeout(timer)
        worker.terminate()
        reject(new Error(m.error))
      },
      res: (m) => {
        waiting.get(m.id)?.(m.r)
        waiting.delete(m.id)
      },
      event: (m) => {
        for (const s of sockets) s.deliver(m.data)
      },
      secret: (m) => onSecret(m.k, m.v),
      applyUpdate: () => onApplyUpdate(),
      notify: (m) => onNotify(m.title, m.body),
    }
    worker.onmessage = ({ data: m }) => handlers[m.t]?.(m)
    worker.onerror = (e) => {
      if (!up) {
        clearTimeout(timer)
        reject(new Error(e.message || 'the hub worker failed'))
      } else failAll('the hub worker stopped')
    }
    worker.postMessage({ t: 'init', ...init })
  })
}
