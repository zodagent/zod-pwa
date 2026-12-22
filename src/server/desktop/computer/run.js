// Runs one computer action on this computer: the part the command line and the agent's tools share.
import { copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { detectSession, PORTAL_SHOT, planAction, runSteps, toolsFor } from './driver.js'
import { setupPlan } from './setup.js'

const have = (name) => !!Bun.which(name)
const desktop = () => process.env.XDG_CURRENT_DESKTOP || ''
const dirOf = () => join(tmpdir(), 'zod-computer')
const manager = () => ['apt-get', 'dnf', 'pacman'].find(have)?.replace('-get', '') || ''

// a command that waits for a dialog nobody answered must not hang the agent: give it a limit, then say so
const limitFor = (cmd) => (cmd[0] === 'pkexec' ? 240000 : cmd[0] === PORTAL_SHOT ? 90000 : 20000)

/** The desktop portal's screenshot: the one silent capture GNOME's Wayland session allows. It may ask the person once on first use. */
async function gdbusShot(out, limit) {
  const token = `zod${Date.now()}`
  const mon = Bun.spawn(['gdbus', 'monitor', '--session', '--dest', 'org.freedesktop.portal.Desktop'], {
    stdout: 'pipe',
    stderr: 'ignore',
  })
  const timer = setTimeout(() => mon.kill(), limit)
  try {
    await Bun.sleep(300)
    const call = Bun.spawn(
      [
        'gdbus',
        'call',
        '--session',
        '--dest',
        'org.freedesktop.portal.Desktop',
        '--object-path',
        '/org/freedesktop/portal/desktop',
        '--method',
        'org.freedesktop.portal.Screenshot.Screenshot',
        '',
        `{'interactive': <false>, 'handle_token': <'${token}'>}`,
      ],
      { stdout: 'ignore', stderr: 'pipe' },
    )
    if ((await call.exited) !== 0)
      return { code: 1, out: '', err: (await new Response(call.stderr).text()).slice(0, 300) }
    let seen = ''
    for await (const chunk of mon.stdout) {
      seen += new TextDecoder().decode(chunk)
      const m = /Response \(uint32 (\d+), \{[^}]*'uri': <'file:\/\/([^']+)'>/.exec(seen)
      if (m) {
        if (m[1] !== '0') return { code: 1, out: '', err: 'the screenshot was not allowed' }
        copyFileSync(decodeURIComponent(m[2]), out)
        return { code: 0, out: '', err: '' }
      }
      if (/Response \(uint32 [1-9]/.test(seen)) return { code: 1, out: '', err: 'the screenshot was not allowed' }
    }
    return {
      code: 124,
      out: '',
      err: 'no answer from the desktop portal: a permission dialog may be waiting on your screen',
    }
  } finally {
    clearTimeout(timer)
    mon.kill()
  }
}

const HELPER = fileURLToPath(new URL('./portal-screenshot.py', import.meta.url))
/** The portal screenshot: through the helper that registers this app with the desktop (so it asks once and remembers), else plain gdbus. */
async function portalShot(out, limit) {
  if (have('python3')) {
    const p = Bun.spawn(['python3', '-I', HELPER, out, String(Math.max(10, Math.floor(limit / 1000) - 5))], {
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const timer = setTimeout(() => p.kill(), limit)
    const [text, code] = await Promise.all([new Response(p.stdout).text(), p.exited])
    clearTimeout(timer)
    let said = {}
    try {
      said = JSON.parse(text.trim().split('\n').pop() || '{}')
    } catch {
      /* no answer */
    }
    if (said.ok) return { code: 0, out: '', err: '' }
    if (!/GLib bindings are missing/.test(said.error || ''))
      return { code: code || 1, out: '', err: said.error || 'the screenshot helper did not answer' }
  }
  return gdbusShot(out, limit)
}

export async function spawn(cmd, env = {}, limit = limitFor(cmd)) {
  if (cmd[0] === PORTAL_SHOT) return portalShot(cmd[1], limit)
  const p = Bun.spawn(cmd, { stdout: 'pipe', stderr: 'pipe', env: { ...process.env, ...env } })
  let late = false
  const timer = setTimeout(() => {
    late = true
    p.kill()
  }, limit)
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
  clearTimeout(timer)
  if (late)
    return {
      code: 124,
      out,
      err: `${cmd[0]} did not finish in ${limit / 1000}s (is a permission dialog waiting on your screen?)`,
    }
  return { code, out, err }
}

/** Which desktop this is and which of its tools are installed. */
export function doctor() {
  const session = detectSession()
  return { session, tools: Object.fromEntries(toolsFor(session).map((t) => [t, have(t)])) }
}

/** What the setup would change on this computer, right now. */
export const setupItems = () => setupPlan({ session: detectSession(), have, manager: manager(), desktop: desktop() })

/**
 * Does one action. A screenshot comes back as base64 PNG and is not left on disk (unless a path was asked for).
 * @returns {Promise<{ ok: boolean, error?: string, path?: string, png?: string }>}
 */
export async function perform(action, args = {}) {
  const dir = dirOf()
  try {
    if (action === 'screenshot') mkdirSync(dir, { recursive: true, mode: 0o700 })
    const steps = planAction(action, args, { session: detectSession(), have, dir, desktop: desktop() })
    const r = await runSteps(steps, spawn)
    if (!r.ok) return { ok: false, error: String(r.err || `exit ${r.code}`).slice(0, 300) }
    if (action !== 'screenshot') return { ok: true }
    const path = steps[0].cmd.at(-1)
    if (args.path) return { ok: true, path }
    const png = readFileSync(path).toString('base64')
    rmSync(path, { force: true })
    return { ok: true, png }
  } catch (e) {
    return { ok: false, error: e.message }
  }
}
