// Zod Agent — desktop auto-updater.
//
// Source is private; compiled builds are published to the PUBLIC repo zodagent/zod-releases. The swap itself (download
// the new build, replace the installed app, start it, quit this one) is Electrobun's own Updater: it knows the installed
// layout, and `release.baseUrl` in electrobun.config.ts already points at that repo. This module wraps it for the splash:
// the splash asks for a check (POST /api/updater/check); a newer build is installed with POST /api/updater/apply while
// the splash polls GET /api/updater/status for progress; the app then relaunches into the new version.
//
// An earlier version of this file unpacked a tarball over the install itself. That tarball was the installer stub, not
// the app, and it replaced the real launcher. Do not reintroduce a hand-rolled install.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { defaultDataDir } from '../core/data-root.js'
import { runsActive } from '../hub/activity.js'
import { contentSource, relaunch } from './content-updater.js'
import { bindUpdater } from './update-bridge.js'

const CHECK_INTERVAL_MS = 30 * 60 * 1000
const NOTES_URL = 'https://api.github.com/repos/zodagent/zod-releases/releases/latest'

// What is new in the release, in the words of its changelog section (best effort: no notes is fine). Markdown marks are dropped so the app
// can show it as plain lines.
async function releaseNotes(version) {
  try {
    const r = await fetch(NOTES_URL, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'zod-agent-updater' },
      signal: AbortSignal.timeout(4000),
    })
    if (!r.ok) return ''
    const j = await r.json()
    if (version && j.tag_name && String(j.tag_name).replace(/^v/, '') !== String(version)) return ''
    return String(j.body || '')
      .split('\n')
      .map((l) =>
        l
          .replace(/^[-*]\s+/, '')
          .replace(/\*\*|`/g, '')
          .trim(),
      )
      .filter(Boolean)
      .slice(0, 6)
      .join('\n')
      .slice(0, 900)
  } catch {
    return ''
  }
}

// The version of the code on disk right now (the repo's package.json: only there when Zod runs from a checkout, as the web
// server does). A web server reads its version once, at start, and has no installer to swap: when the code has moved on, the
// answer is to restart it.
function diskVersionFromRepo() {
  try {
    return JSON.parse(readFileSync(join(import.meta.dir, '../../../package.json'), 'utf-8')).version || null
  } catch {
    return null
  }
}

export function cmp(a, b) {
  const pa = String(a || '0.0.0')
    .split('.')
    .map((n) => parseInt(n, 10) || 0)
  const pb = String(b || '0.0.0')
    .split('.')
    .map((n) => parseInt(n, 10) || 0)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1
    if ((pa[i] || 0) < (pb[i] || 0)) return -1
  }
  return 0
}

// Is this an installed app? Only an installed build knows its channel and where its updates are (baseUrl). A dev run or the web server reads
// empty values and has nothing to swap: asking would only fail with "Failed to fetch update info from /-linux-x64-update.json".
export const isInstalled = (info) => !!(info?.channel && info.channel !== 'dev' && info.baseUrl)

// Electrobun's Updater, or null when this is not an installed app (dev run, browser server): there is nothing to swap.
async function loadElectrobunUpdater() {
  try {
    // Electrobun reads ../Resources/version.json (next to the installed app's bin folder) and prints a stack trace when it is missing:
    // a dev run or the browser server has no such file, so look first and stay quiet.
    if (!(await Bun.file('../Resources/version.json').exists())) return null
    const { Updater } = await import('electrobun/bun')
    const info = await Updater.getLocalInfo()
    return isInstalled(info) ? Updater : null
  } catch {
    return null
  }
}

// Content updates (content-updater.js): only the installed app, which starts through shell.js; a dev run and the web server have none.
function defaultContent(appVersion) {
  if (process.env.ZOD_NO_CONTENT === '1' || !globalThis.__zodShell) return null
  return contentSource({
    root: join(defaultDataDir(), 'content'),
    shellVersion: globalThis.__zodContent?.shellVersion || appVersion,
  })
}

/**
 * @param {string} appVersion the running app's version
 * @param {object} [opts]
 * @param {(status: object) => void} [opts.onStatus] called whenever the status changes
 * @param {boolean} [opts.autoCheck] re-check every 30 minutes (default true)
 * @param {() => Promise<object|null>} [opts.loadUpdater] swap in another updater (tests)
 * @param {() => string|null} [opts.diskVersion] the version of the code on disk (tests)
 */
export function startUpdater(
  appVersion,
  {
    onStatus,
    autoCheck = true,
    loadUpdater = loadElectrobunUpdater,
    diskVersion = diskVersionFromRepo,
    content = defaultContent(appVersion),
    restartApp = relaunch,
    isBusy = () => false, // a chat is open and answering (the hub); runs the server started itself are asked of hub/activity.js
    firstCheckMs = 20000,
    retryMs = 30000,
    noticeMs = 3000,
    settleMs = 2000, // a moment after the download before the first look at whether anything is running
  } = {},
) {
  let pending = null // the content update found by the last check
  let busy = false
  let applying = false
  const status = { state: 'idle', info: null, progress: 0, error: null }

  function broadcast() {
    try {
      onStatus?.({ ...status, current: appVersion })
    } catch {}
  }

  // no new installer: is there new content (the same app code, built once for every system)?
  async function noInstallerUpdate(r, U) {
    const c = U && content ? await content.check(appVersion).catch(() => null) : null
    if (c?.manifest) {
      pending = c.manifest
      const st = content.store.state()
      // downloaded and not yet tried: it only needs the app to start again (one that was tried and did not come up is fetched again)
      const done = st.current === pending.version && !st.booting
      status.state = done ? 'restart' : 'available'
      status.info = { version: pending.version, kind: 'content', notes: String(pending.notes || '').slice(0, 900) }
    } else if (r?.error && content?.lastOk !== true) {
      // the installer channel failing is only a problem when the content channel could not answer either: content updates are how most releases arrive
      status.error = String(r.error)
    }
  }

  async function check() {
    if (process.env.ZOD_NO_UPDATE) return { available: false, disabled: true }
    if (busy || applying) return { available: status.state === 'available', ...(status.info || {}) }
    busy = true
    status.state = 'checking'
    status.progress = 0
    status.error = null
    broadcast()
    try {
      const U = await loadUpdater()
      const r = U ? await U.checkForUpdate() : null
      const disk = U ? null : diskVersion()
      if (disk && cmp(disk, appVersion) > 0) {
        // not an installed app (the web server, a dev run): the newer code is already on disk, this process just has to restart
        status.state = 'restart'
        status.info = { version: disk }
      } else if (r?.updateAvailable && !r.error && cmp(r.version, appVersion) > 0) {
        // Electrobun compares build hashes; also require a higher version so a rollback is never "installed" as an update
        status.state = 'available'
        status.info = { version: r.version, notes: await releaseNotes(r.version) }
      } else {
        status.state = 'idle'
        status.info = null
        await noInstallerUpdate(r, U)
      }
    } catch (e) {
      // Offline or the host is down: not an app error, just no update right now.
      status.state = 'idle'
      status.info = null
      status.error = String(e?.message || e)
    } finally {
      busy = false
      broadcast()
    }
    return {
      available: status.state === 'available',
      restart: status.state === 'restart',
      ...(status.info || {}),
      error: status.error,
    }
  }

  // restart:true  download, install, relaunch into the new build (the splash).
  // restart:false download only (the closing splash): the next launch installs it from disk in a moment.
  // "Restart now" must always do something: start the app again, or say why it cannot (a dev run and the web server have no launcher)
  function restartNow() {
    if (restartApp()) return
    status.state = 'error'
    status.error = 'Close Zod and open it again to finish updating.'
    broadcast()
  }

  // A content update that has been downloaded restarts the app by itself, once nothing would be cut off (no chat answering, no routine
  // running), after a short "Installing the update" notice on the card. ZOD_NO_AUTO_RESTART=1 leaves the restart to the person.
  let restartTimer = null
  function scheduleRestart() {
    if (restartTimer || process.env.ZOD_NO_AUTO_RESTART || !pending) return
    const later = (fn, ms) => {
      restartTimer = setTimeout(fn, ms)
      restartTimer.unref?.()
    }
    const attempt = () => {
      if (isBusy() || runsActive() > 0) return later(attempt, retryMs)
      status.state = 'installing'
      broadcast()
      later(() => {
        restartTimer = null
        restartNow()
      }, noticeMs)
    }
    later(attempt, settleMs)
  }

  // new content: download, verify and put it in place; the next start runs it
  async function downloadContent(restart) {
    await content.download(pending, (p) => {
      status.progress = p
      broadcast()
    })
    status.progress = 1
    status.state = 'updated'
    broadcast()
    applying = false
    if (restart) restartNow()
  }

  async function apply({ restart = true } = {}) {
    if (applying) return
    // "Restart now" on a downloaded update ("Update installed" or "Restart to finish updating"): start the app again so it runs it
    if ((status.state === 'restart' || status.state === 'updated') && restart) return restartNow()
    if (status.state !== 'available') return
    applying = true
    status.state = 'downloading'
    status.progress = 0
    status.error = null
    broadcast()
    try {
      if (pending && status.info?.kind === 'content') return await downloadContent(restart)
      const U = await loadUpdater()
      if (!U) throw new Error('updates install only in the installed app')
      U.onStatusChange?.((e) => {
        if (e?.status === 'download-progress' && typeof e.details?.progress === 'number') {
          status.progress = Math.max(0, Math.min(1, e.details.progress / 100))
        } else if (e?.status === 'launching-new-version' || e?.status === 'complete') {
          status.state = 'updated' // the new build is in place and about to start; this app quits next
          broadcast()
        }
      })
      await U.downloadUpdate()
      status.progress = 1
      if (!restart) {
        status.state = 'updated'
        broadcast()
        return
      }
      status.state = 'installing'
      broadcast()
      await U.applyUpdate() // swaps the app, starts the new one and quits this one
    } catch (e) {
      status.state = 'error'
      status.error = `Update failed: ${String(e?.message || e)}`
      applying = false
      broadcast()
    }
  }

  if (autoCheck && !process.env.ZOD_NO_UPDATE) {
    // The splash asks for the first check itself; this keeps long-running sessions current too.
    // Every check also downloads what it finds (without restarting), so the next start installs it from disk even if the splash's own
    // check was too slow, or the app was opened offline and later came online.
    const checkAndFetch = async () => {
      const r = await check()
      if (r?.available) await apply({ restart: false })
      if (status.info?.kind === 'content' && (status.state === 'updated' || status.state === 'restart'))
        scheduleRestart()
    }
    setInterval(checkAndFetch, CHECK_INTERVAL_MS)
    setTimeout(checkAndFetch, firstCheckMs).unref?.()
  }

  const api = {
    check,
    apply,
    getVersion: () => appVersion,
    getStatus: () => ({ ...status, current: appVersion }),
  }
  bindUpdater(api) // the agent and routines reach the updater through this (app.update_check, app.update_install)
  return api
}
