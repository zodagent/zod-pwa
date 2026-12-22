// ── One Zod at a time ─────────────────────────────────────────────────────────────────────────────────────────────────────
// Starting the app a second time (a shortcut double-click, the launcher after an update, an old copy next to a new one) must not open a
// second app on the same data: the first one is brought forward and the second one ends. The proof that a copy is running is a lock file
// in the data folder holding the running copy's process id; a lock whose process is gone (a crash, a power cut) is stale and is taken over.
// A second start also leaves a "show" note (a file) that the first copy sees within a second and answers by raising its window.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const alive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e?.code === 'EPERM' // the process exists but is not ours: still running
  }
}

/**
 * @param {string} dir the data folder (the lock lives in it)
 * @param {{ pid?: number, isAlive?: (pid: number) => boolean }} [opts] tests inject these
 * @returns {{ first: boolean, onShow: (fn: () => void) => void, release: () => void }}
 */
export function acquireInstance(dir, { pid = process.pid, isAlive = alive } = {}) {
  mkdirSync(dir, { recursive: true })
  // a restart started by the copy that is ending (an update): wait for it to be gone instead of being refused by its lock
  const from = Number(process.env.ZOD_RELAUNCH_FROM)
  for (let i = 0; from && from !== pid && isAlive(from) && i < 150; i++)
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
  const lock = join(dir, 'zod-app.lock')
  const note = join(dir, 'zod-app.show')
  const mine = () => {
    try {
      return JSON.parse(readFileSync(lock, 'utf8')).pid === pid
    } catch {
      return false
    }
  }
  const take = () => {
    // write beside the lock and rename over it: two copies starting in the same instant cannot both end up believing they own it
    const tmp = `${lock}.${pid}`
    writeFileSync(tmp, JSON.stringify({ pid, at: Date.now() }))
    renameSync(tmp, lock)
    return mine()
  }

  let first = true
  if (existsSync(lock)) {
    let held = null
    try {
      held = JSON.parse(readFileSync(lock, 'utf8'))
    } catch {
      /* a half-written or damaged lock: take it over */
    }
    const age = Date.now() - (held?.at || statSync(lock).mtimeMs)
    // a running owner holds the lock; a young lock whose owner we cannot see yet is a copy still starting
    if (held && held.pid !== pid && (isAlive(held.pid) || age < 2000)) first = false
  }
  if (first) first = take()
  if (!first) {
    try {
      writeFileSync(note, String(Date.now()))
    } catch {}
    return { first: false, onShow() {}, release() {} }
  }

  let timer = null
  let seen = 0
  const release = () => {
    clearInterval(timer)
    timer = null
    try {
      if (mine()) rmSync(lock, { force: true })
    } catch {}
  }
  process.once('exit', release)
  return {
    first: true,
    // call `fn` whenever another start asked for this copy to come forward
    onShow(fn) {
      clearInterval(timer)
      timer = setInterval(() => {
        try {
          const t = statSync(note).mtimeMs
          if (t > seen) {
            if (seen) fn()
            seen = t
          }
        } catch {
          /* no note yet */
        }
        if (!mine()) take() // someone removed the lock (a cleanup tool): put it back, we are still running
      }, 1000)
      timer.unref?.()
      try {
        seen = statSync(note).mtimeMs
      } catch {}
    },
    release,
  }
}
