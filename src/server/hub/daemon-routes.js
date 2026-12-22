// /api/daemon: the Zod daemon (https://github.com/zodagent/zod-daemon) seen from the app. The app's server talks to the daemon on this
// computer with the daemon's own admin token, read from the daemon's folder; the token never goes to the page. Only this computer may ask.
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** The daemon's folder, as the daemon itself picks it (Go's os.UserConfigDir + "zod-daemon"; ZOD_DAEMON_DIR overrides). */
export function daemonDir(env = process.env, platform = process.platform, home = homedir()) {
  if (env.ZOD_DAEMON_DIR) return env.ZOD_DAEMON_DIR
  if (platform === 'win32') return join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'zod-daemon')
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'zod-daemon')
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'zod-daemon')
}

const readJson = (p) => {
  try {
    return JSON.parse(readFileSync(p, 'utf8'))
  } catch {
    return null
  }
}

const call = async (port, token, method, path) => {
  const r = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(4000),
  })
  return r.json()
}

/** Is a daemon answering on the port in its state file? Returns { port, token } or null. */
async function find(dir) {
  const st = readJson(join(dir, 'state.json'))
  if (!st?.port) return null
  try {
    const r = await fetch(`http://127.0.0.1:${st.port}/api/browser/hello`, { signal: AbortSignal.timeout(800) })
    const j = await r.json()
    if (!j?.daemon) return null
    const token = existsSync(join(dir, 'token')) ? readFileSync(join(dir, 'token'), 'utf8').trim() : ''
    return token ? { port: st.port, token } : null
  } catch {
    return null
  }
}

/** Start the daemon if it is installed (the install script puts it on the PATH). Resolves when it was asked to start. */
function startInstalled() {
  return new Promise((resolve) => {
    const c = spawn('zod-daemon', ['start'], { stdio: 'ignore', windowsHide: true })
    c.on('error', () => resolve(false))
    c.on('exit', (code) => resolve(code === 0))
  })
}

const ACTIONS = new Set(['pause', 'resume', 'restart', 'quit'])

/** /api/daemon[/<action>]: returns { json, status } like the other hub route helpers. */
export async function daemonApi({ method, seg, remote }, dir = daemonDir()) {
  if (remote)
    return { json: { ok: false, error: 'the daemon is controlled from the computer it runs on' }, status: 403 }
  const found = await find(dir)
  if (method === 'GET' && seg.length === 1) {
    if (!found) return { json: { ok: true, running: false, installed: existsSync(dir) } }
    const s = await call(found.port, found.token, 'GET', '/api/daemon/status')
    return { json: { ...s, running: true, installed: true } }
  }
  if (method === 'POST' && seg[1] === 'start') {
    if (found) return { json: { ok: true, running: true } }
    const ok = await startInstalled()
    return {
      json: {
        ok,
        running: ok,
        error: ok ? undefined : 'the daemon is not installed: see github.com/zodagent/zod-daemon',
      },
      status: ok ? 200 : 404,
    }
  }
  if (method === 'POST' && ACTIONS.has(seg[1])) {
    if (!found) return { json: { ok: false, error: 'the daemon is not running' }, status: 409 }
    return { json: await call(found.port, found.token, 'POST', `/api/daemon/${seg[1]}`) }
  }
  return null
}
