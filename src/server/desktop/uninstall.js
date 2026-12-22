// "Uninstall Zod Agent…" in the tray menu: which uninstaller belongs to this install, and starting it. Each platform has its own:
//   Windows   the Inno Setup uninstaller beside the app folder (installer/windows/zod-setup.iss)
//   Linux     uninstall.sh that install.sh copied next to the app (installer/linux/uninstall.sh)
//   macOS     installer/macos/uninstall.sh, carried inside the app (the same script is on the disk image as "Uninstall Zod Agent.command")
// The uninstaller asks, then stops this Zod itself (it gets the process id), so choosing "No" leaves the app running. A portable install
// (a folder on a drive) has nothing on this computer to uninstall: no entry is offered.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import MAC_SCRIPT from '../../../installer/macos/uninstall.sh' with { type: 'text' }
import { portableRoot } from '../core/data-root.js'

/**
 * @param {{ platform?: string, execPath?: string, env?: Record<string, string | undefined>, home?: string, exists?: (p: string) => boolean, portable?: boolean }} [o]
 * @returns {{ cmd: string, args: string[], env: Record<string, string>, script?: string } | null}
 */
export function uninstallPlan({
  platform = process.platform,
  execPath = process.execPath,
  env = process.env,
  home = homedir(),
  exists = existsSync,
  portable = !!portableRoot(execPath),
} = {}) {
  if (portable) return null
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA || join(home, 'AppData', 'Local')
    const exe = join(local, 'dev.zodagent.app', 'uninstall', 'unins000.exe')
    return exists(exe) ? { cmd: exe, args: [], env: {} } : null
  }
  if (platform === 'darwin') {
    const at = execPath.indexOf('.app/')
    if (at < 0) return null // not running from an installed app (a dev run): nothing to remove
    return { cmd: 'sh', args: [], env: { ZOD_APP_PATH: execPath.slice(0, at + 4) }, script: MAC_SCRIPT }
  }
  // Linux: install.sh copies the bundle and uninstall.sh into one folder, with the program under bin/
  let dir = dirname(execPath)
  for (let i = 0; i < 4; i++, dir = dirname(dir)) {
    if (exists(join(dir, 'uninstall.sh')) && exists(join(dir, 'bin')))
      return { cmd: 'sh', args: [join(dir, 'uninstall.sh')], env: {} }
  }
  const fallback = join(env.XDG_DATA_HOME || join(home, '.local', 'share'), 'zod-agent', 'uninstall.sh')
  return exists(fallback) ? { cmd: 'sh', args: [fallback], env: {} } : null
}

/** Starts the uninstaller on its own (it outlives this program: it removes the folder this program runs from). */
export function startUninstall(plan) {
  const args = [...plan.args]
  if (plan.script) {
    const dir = join(tmpdir(), 'zod-uninstall')
    mkdirSync(dir, { recursive: true })
    const file = join(dir, 'uninstall.sh')
    writeFileSync(file, plan.script, { mode: 0o700 })
    args.unshift(file)
  }
  // On Windows the uninstaller must not be a child of this program: it stops this program with `taskkill /T`, which takes the whole
  // tree of processes this program started — the uninstaller included. It would kill itself halfway through removing the app, leaving
  // a half-deleted install with no uninstaller to finish the job (that is the state this machine was left in). `start` puts it under
  // a cmd.exe that exits at once, so it belongs to no tree this program can be killed in, while still inheriting the environment
  // (ZOD_UNINSTALL_PID travels with it).
  const onWindows = process.platform === 'win32'
  const child = spawn(
    onWindows ? process.env.ComSpec || 'cmd.exe' : plan.cmd,
    onWindows ? ['/c', 'start', '', plan.cmd, ...args] : args,
    {
      detached: !onWindows,
      windowsHide: onWindows,
      stdio: 'ignore',
      env: { ...process.env, ...plan.env, ZOD_UNINSTALL_PID: String(process.pid) },
    },
  )
  child.on('error', () => {})
  child.unref()
}
