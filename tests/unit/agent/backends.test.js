import { expect, test } from 'bun:test'
import { backendCommand, backendOf } from '../../../src/server/agent/backends.js'

test('local is the default and builds nothing; docker mounts the folder with no privileges; ssh quotes the command and needs a host', () => {
  expect(backendOf({})).toBe('local')
  expect(backendOf({ terminalBackend: 'x' })).toBe('local')
  expect(backendCommand('ls', { cwd: '/p', settings: {} })).toBeNull()
  const d = backendCommand('npm test', {
    cwd: '/home/me/proj',
    settings: { terminalBackend: 'docker', terminalDockerImage: 'node:22' },
  })
  expect(d.bin).toBe('docker')
  expect(d.args).toEqual(
    expect.arrayContaining(['--rm', '--cap-drop', 'ALL', 'no-new-privileges', '/home/me/proj:/work', 'node:22']),
  )
  expect(d.args.slice(-3)).toEqual(['bash', '-lc', 'npm test'])
  expect(d.args).not.toContain('none')
  expect(
    backendCommand('x', { cwd: '/p', settings: { terminalBackend: 'docker', terminalDockerNetwork: 'none' } }).args,
  ).toEqual(expect.arrayContaining(['--network', 'none']))
  expect(() =>
    backendCommand('x', {
      cwd: '/p',
      settings: { terminalBackend: 'docker', terminalDockerImage: 'bad image; rm -rf /' },
    }),
  ).toThrow(/not valid/)
  const s = backendCommand("echo 'hi'", {
    settings: { terminalBackend: 'ssh', terminalSshHost: 'me@box.example', terminalSshDir: '/srv/app' },
  })
  expect(s.bin).toBe('ssh')
  expect(s.args).toEqual(expect.arrayContaining(['BatchMode=yes', 'me@box.example']))
  expect(s.args.at(-1)).toBe("bash -lc 'cd '\\''/srv/app'\\'' && echo '\\''hi'\\'''")
  expect(() => backendCommand('x', { settings: { terminalBackend: 'ssh' } })).toThrow(/user@host/)
  expect(() =>
    backendCommand('x', { settings: { terminalBackend: 'ssh', terminalSshHost: '-oProxyCommand=evil' } }),
  ).toThrow(/user@host/)
})
