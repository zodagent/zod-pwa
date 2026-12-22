// The network side of content updates (what a release publishes and how an installed app takes it); the trust rules are in content.js.
//
// A release has two small files for this beside the installers: zod-content.json (version, the oldest shell it runs on, SHA-256, signature)
// and the archive it names. They are built and uploaded from one machine (the Linux release machine): the same code runs on every system.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { cmp, contentStore, problem } from './content.js'

// a rolling release of its own (never "latest": the website's downloads and the installer updates read that one)
const BASE = process.env.ZOD_CONTENT_BASE || 'https://github.com/zodagent/zod-releases/releases/download/content/'

// GitHub's download cache can keep serving the previous manifest (or archive) for minutes after a release is replaced, so every request carries
// a changing query: without it an installed app is blind to a new version until the cache expires.
const fresh = (name) => `${BASE}${encodeURIComponent(name)}?t=${Date.now()}`

// tar is on macOS, Linux and Windows 10+. The listing is read first: an entry that climbs out of the folder or names an absolute path
// means the archive is refused before anything is written.
function extractTarGz(bytes, dest) {
  const file = `${dest}.download.tgz`
  writeFileSync(file, bytes)
  try {
    const list = spawnSync('tar', ['-tzf', file], { encoding: 'utf8', maxBuffer: 1 << 26 })
    if (list.status !== 0) throw new Error('the archive could not be read')
    for (const name of list.stdout.split('\n').filter(Boolean))
      if (/^([/\\]|[A-Za-z]:)/.test(name) || name.split(/[/\\]/).includes('..'))
        throw new Error('the archive has an unsafe path')
    const r = spawnSync('tar', ['-xzf', file, '-C', dest], { encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`the archive could not be unpacked: ${r.stderr || r.status}`)
  } finally {
    rmSync(file, { force: true })
  }
}

/**
 * @param {{ root: string, shellVersion: string, fetchImpl?: typeof fetch, extract?: Function }} o
 */
export function contentSource({ root, shellVersion, fetchImpl = fetch, extract = extractTarGz }) {
  const store = contentStore(root)
  let lastOk = false // did the last check reach the host and read a valid, signed manifest (whether or not it was newer)?
  return {
    store,
    get lastOk() {
      return lastOk
    },
    /** @returns {Promise<{ manifest: object, kind: 'content' } | { needsShell: string } | null>} a newer content version, or null */
    async check(running) {
      lastOk = false
      const r = await fetchImpl(fresh('zod-content.json'), {
        signal: AbortSignal.timeout(8000),
        redirect: 'follow',
        cache: 'no-store',
      })
      if (!r.ok) return null
      const manifest = await r.json()
      if (problem(manifest, null)) return null // unsigned or malformed: not an update
      lastOk = true
      if (cmp(manifest.version, running) <= 0) return null
      if (store.state().bad.includes(manifest.version)) return null
      if (cmp(shellVersion, manifest.shellMin) < 0) return { needsShell: manifest.shellMin, version: manifest.version }
      return { manifest, kind: 'content' }
    },
    /** Download, verify and put it in place; the next start runs it. */
    async download(manifest, onProgress = () => {}) {
      const r = await fetchImpl(fresh(manifest.file), { redirect: 'follow', cache: 'no-store' })
      if (!r.ok) throw new Error(`download failed (${r.status})`)
      const total = Number(r.headers.get('content-length')) || manifest.size || 0
      const chunks = []
      let got = 0
      for await (const c of r.body) {
        chunks.push(c)
        got += c.length
        if (total) onProgress(Math.min(1, got / total))
      }
      store.install(manifest, Buffer.concat(chunks), { shellVersion, extract })
    },
  }
}

/**
 * Start the app again from its launcher and end this one. The new copy waits for this one to be gone (ZOD_RELAUNCH_FROM, see
 * single-instance.js), so the one-copy rule never refuses the restart.
 */
// Is this bun the one inside an installed Zod (its Resources/version.json names this app on the stable channel)? A launcher that merely sits in the
// same folder as some other bun (a dev checkout, an old extraction) is never started.
function installedApp(exec) {
  try {
    const v = JSON.parse(readFileSync(join(dirname(exec), '..', 'Resources', 'version.json'), 'utf8'))
    return v.identifier === 'dev.zodagent.app' && v.channel === 'stable'
  } catch {
    return false
  }
}

// Is this server the child of buildScripts/dev-browser.mjs? (the flag it sets, or — for a watcher started before the flag existed — the parent's command line)
function underDevWatcher(env = process.env) {
  if (env.ZOD_DEV_BROWSER === '1') return true
  try {
    if (process.platform === 'linux')
      return readFileSync(`/proc/${process.ppid}/cmdline`, 'utf8').includes('dev-browser')
  } catch {}
  return false
}

export function relaunch({
  quit = () => (globalThis.__zodShell?.Utils?.quit ? globalThis.__zodShell.Utils.quit() : process.exit(0)),
  exec = process.execPath,
  env = process.env,
} = {}) {
  // the HMR dev server (buildScripts/dev-browser.mjs) starts a fresh server whenever its child exits: ending this process is a restart there
  if (underDevWatcher(env)) {
    setTimeout(quit, 100)
    return true
  }
  const launcher = join(dirname(exec), process.platform === 'win32' ? 'launcher.exe' : 'launcher')
  if (!installedApp(exec) || !existsSync(launcher)) return false // not an installed app (a dev run, the web server): there is nothing to start again
  try {
    const p = spawn(launcher, [], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: { ...process.env, ZOD_RELAUNCH_FROM: String(process.pid) },
    })
    p.on('error', () => {})
    p.unref()
  } catch {
    return false
  }
  setTimeout(quit, 400)
  return true
}
