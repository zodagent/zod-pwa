// A sleep that keeps time when the tab is hidden. A browser slows a hidden page's timers (to once a second, and in long-hidden tabs to once a minute), which
// stretched every retry wait of a run in a background tab; a timer in a worker is not slowed that way. Where there is no worker, an ordinary timer (and an
// ordinary timer is also the backstop, so a worker that never loads cannot stall a run).
let worker
let n = 0
const waiting = new Map()

function timerWorker() {
  if (worker !== undefined) return worker
  worker = null
  try {
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL?.createObjectURL !== 'function')
      return worker
    const src = 'onmessage=(e)=>{const id=e.data.id;setTimeout(()=>postMessage(id),e.data.ms)}'
    worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })))
    worker.onmessage = (e) => {
      waiting.get(e.data)?.()
      waiting.delete(e.data)
    }
    worker.onerror = () => {
      worker = null
    }
  } catch {
    worker = null
  }
  return worker
}

export function sleep(ms) {
  return new Promise((/** @type {(v?: unknown) => void} */ resolve) => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      resolve()
    }
    const w = timerWorker()
    if (w) {
      const id = ++n
      waiting.set(id, finish)
      w.postMessage({ id, ms })
      setTimeout(finish, ms + 3000) // the backstop
    } else setTimeout(finish, ms)
  })
}
