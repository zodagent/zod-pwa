// ── Where a command runs: here, in a container, or on another machine ─────────────────────────────────────────────────────
// Hermes runs its terminal on six backends so the agent need not touch the machine it is chatting from. Zod adds the two that need nothing but a
// program that is already there:
//   local   (default)  on this computer, as the person
//   docker             a throw-away container per command: the working folder mounted at /work, no extra privileges, a process limit, network on
//                      unless settings.terminalDockerNetwork is "none". Image: settings.terminalDockerImage (default ubuntu:24.04)
//   ssh                on another machine: settings.terminalSshHost ("user@host"), in settings.terminalSshDir. Key login only (BatchMode): a
//                      password prompt cannot be answered, so it fails instead of hanging
// The approval rules do not change: a command that only looks still runs without asking, everything else asks, wherever it would run.
// This only builds the program and arguments; the callers (terminal.js, workspace.js) start it.
const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`
const IMAGE = /^[a-z0-9][a-z0-9._\-/:@]{0,150}$/i
const HOST = /^[a-z0-9_.-]+@[a-z0-9.-]+$|^[a-z0-9.-]+$/i

export const backendOf = (settings = {}) =>
  ['docker', 'ssh'].includes(settings.terminalBackend) ? settings.terminalBackend : 'local'

// -> { bin, args, where } for docker / ssh, or null for local (the caller's own shell). Throws when the backend is chosen but not set up.
export function backendCommand(command, { cwd = '', settings = {} } = {}) {
  const b = backendOf(settings)
  if (b === 'docker') {
    const image = String(settings.terminalDockerImage || 'ubuntu:24.04').trim()
    if (!IMAGE.test(image))
      throw new Error(`the Docker image name "${image.slice(0, 60)}" is not valid (Settings > Terminal)`)
    const net = settings.terminalDockerNetwork === 'none' ? ['--network', 'none'] : []
    const mount = cwd ? ['-v', `${cwd}:/work`, '-w', '/work'] : []
    return {
      bin: 'docker',
      args: [
        'run',
        '--rm',
        '-i',
        '--cap-drop',
        'ALL',
        '--security-opt',
        'no-new-privileges',
        '--pids-limit',
        '256',
        ...net,
        ...mount,
        image,
        'bash',
        '-lc',
        String(command),
      ],
      where: `in a ${image} container`,
    }
  }
  if (b === 'ssh') {
    const host = String(settings.terminalSshHost || '').trim()
    if (!host || !HOST.test(host) || host.startsWith('-'))
      throw new Error('set the SSH host as user@host (Settings > Terminal)')
    const dir = String(settings.terminalSshDir || '').trim()
    const remote = (dir ? `cd ${q(dir)} && ` : '') + String(command)
    return {
      bin: 'ssh',
      args: ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', host, '--', `bash -lc ${q(remote)}`],
      where: `on ${host}`,
    }
  }
  return null
}
