import { describe, expect, test } from 'bun:test'
import { uninstallPlan } from '../../../src/server/desktop/uninstall.js'

// The plan is built with path.join, so it carries "\" on Windows and "/" elsewhere, while these paths are written with "/".
// Compare them with the separators taken out, so the same expectations hold on every computer.
const norm = (p) => String(p).replace(/[\\/]+/g, '/')
const files =
  (...paths) =>
  (p) =>
    paths.map(norm).includes(norm(p))

describe('the uninstaller the tray offers', () => {
  test('Windows runs the Inno Setup uninstaller beside the app folder', () => {
    const exe = 'C:/Users/me/AppData/Local/dev.zodagent.app/uninstall/unins000.exe'
    const plan = uninstallPlan({
      platform: 'win32',
      env: { LOCALAPPDATA: 'C:/Users/me/AppData/Local' },
      home: 'C:/Users/me',
      exists: files(exe),
      portable: false,
    })
    expect(plan && { ...plan, cmd: norm(plan.cmd) }).toMatchObject({ cmd: norm(exe), args: [] })
    expect(uninstallPlan({ platform: 'win32', env: {}, home: '/h', exists: () => false, portable: false })).toBeNull()
  })

  test('Linux finds the uninstall.sh next to bin/, and falls back to the usual install folder', () => {
    const at = uninstallPlan({
      platform: 'linux',
      execPath: '/home/me/.local/share/zod-agent/bin/bun',
      home: '/home/me',
      exists: files('/home/me/.local/share/zod-agent/uninstall.sh', '/home/me/.local/share/zod-agent/bin'),
      portable: false,
    })
    expect(at && { ...at, args: at.args.map(norm) }).toMatchObject({
      cmd: 'sh',
      args: [norm('/home/me/.local/share/zod-agent/uninstall.sh')],
    })
    const fb = uninstallPlan({
      platform: 'linux',
      execPath: '/opt/elsewhere/bun',
      env: {},
      home: '/home/me',
      exists: files('/home/me/.local/share/zod-agent/uninstall.sh'),
      portable: false,
    })
    expect(norm(fb?.args[0])).toBe(norm('/home/me/.local/share/zod-agent/uninstall.sh'))
    expect(
      uninstallPlan({
        platform: 'linux',
        execPath: '/x/bun',
        env: {},
        home: '/h',
        exists: () => false,
        portable: false,
      }),
    ).toBeNull()
  })

  test('macOS removes the .app it runs from, with the script carried inside the program', () => {
    const plan = uninstallPlan({
      platform: 'darwin',
      execPath: '/Applications/Zod Agent.app/Contents/MacOS/bun',
      portable: false,
    })
    expect(plan?.env.ZOD_APP_PATH).toBe('/Applications/Zod Agent.app')
    expect(plan?.script).toContain('Uninstall Zod Agent')
    // a dev run, outside an installed app, has nothing to remove
    expect(uninstallPlan({ platform: 'darwin', execPath: '/usr/local/bin/bun', portable: false })).toBeNull()
  })

  test('a portable install has nothing on this computer to uninstall', () => {
    expect(
      uninstallPlan({
        platform: 'linux',
        execPath: '/media/usb/ZodPortable/bin/bun',
        exists: () => true,
        portable: true,
      }),
    ).toBeNull()
  })
})
