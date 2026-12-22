// The Linux and macOS uninstall scripts really remove things, so they run here against folders of their own (never the real ones).
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dirs = []
const sandbox = () => {
  const root = mkdtempSync(join(tmpdir(), 'zod-un-'))
  dirs.push(root)
  const app = join(root, 'app')
  const data = join(root, 'data')
  const config = join(root, 'config')
  const home = join(root, 'home')
  for (const d of [
    join(app, 'bin'),
    join(data, 'workspace'),
    join(config, 'secrets'),
    join(home, '.local', 'share', 'applications'),
  ])
    mkdirSync(d, { recursive: true })
  writeFileSync(join(home, '.local', 'share', 'applications', 'zod-agent.desktop'), '[Desktop Entry]')
  writeFileSync(join(config, 'secrets', 'key'), 'sk-test')
  return { root, app, data, config, home }
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const run = (script, s, extra = {}) =>
  Bun.spawnSync(['sh', script], {
    cwd: s.root,
    stdin: null,
    env: {
      PATH: process.env.PATH,
      HOME: s.home,
      ZOD_DATA_DIR: s.data,
      ZOD_CONFIG_DIR: s.config,
      XDG_DATA_HOME: join(s.home, '.local', 'share'),
      XDG_CONFIG_HOME: join(s.home, '.config'),
      ...extra,
    },
  })

describe('installer/linux/uninstall.sh', () => {
  const place = (s) => {
    const sh = join(s.app, 'uninstall.sh')
    writeFileSync(sh, require('node:fs').readFileSync(join(import.meta.dir, '../../../installer/linux/uninstall.sh')))
    return sh
  }

  test('removes the app and its menu entry and keeps your data when you say keep', () => {
    const s = sandbox()
    const r = run(place(s), s, { ZOD_UNINSTALL_DATA: 'yes' })
    expect(r.exitCode).toBe(0)
    expect(existsSync(s.app)).toBe(false)
    expect(existsSync(join(s.home, '.local', 'share', 'applications', 'zod-agent.desktop'))).toBe(false)
    expect(existsSync(join(s.data, 'workspace'))).toBe(true)
    expect(existsSync(join(s.config, 'secrets', 'key'))).toBe(true)
  })

  test('deletes the data and the saved keys too when you say delete', () => {
    const s = sandbox()
    expect(run(place(s), s, { ZOD_UNINSTALL_DATA: 'no' }).exitCode).toBe(0)
    expect(existsSync(s.app)).toBe(false)
    expect(existsSync(s.data)).toBe(false)
    expect(existsSync(s.config)).toBe(false)
  })

  test("never deletes a folder that is not Zod's", () => {
    const s = sandbox()
    rmSync(join(s.data, 'workspace'), { recursive: true })
    writeFileSync(join(s.data, 'photos.txt'), 'mine')
    rmSync(join(s.config, 'secrets'), { recursive: true })
    writeFileSync(join(s.config, 'other.txt'), 'mine')
    run(place(s), s, { ZOD_UNINSTALL_DATA: 'no' })
    expect(existsSync(join(s.data, 'photos.txt'))).toBe(true)
    expect(existsSync(join(s.config, 'other.txt'))).toBe(true)
  })

  test('with nobody to ask it removes nothing', () => {
    const s = sandbox()
    expect(run(place(s), s).exitCode).toBe(0)
    expect(existsSync(s.app)).toBe(true)
    expect(existsSync(join(s.data, 'workspace'))).toBe(true)
  })
})

describe('installer/macos/uninstall.sh', () => {
  test('removes the .app it is told about, and the data only on request', () => {
    const s = sandbox()
    const sh = join(import.meta.dir, '../../../installer/macos/uninstall.sh')
    const bundle = join(s.root, 'Zod Agent.app')
    mkdirSync(join(bundle, 'Contents'), { recursive: true })
    const keep = Bun.spawnSync(['sh', sh], {
      cwd: s.root,
      stdin: null,
      env: {
        PATH: process.env.PATH,
        HOME: s.home,
        ZOD_DATA_DIR: s.data,
        ZOD_CONFIG_DIR: s.config,
        ZOD_APP_PATH: bundle,
        ZOD_UNINSTALL_DATA: 'yes',
      },
    })
    expect(keep.exitCode).toBe(0)
    expect(existsSync(bundle)).toBe(false)
    expect(existsSync(join(s.data, 'workspace'))).toBe(true)
    mkdirSync(bundle, { recursive: true })
    Bun.spawnSync(['sh', sh], {
      cwd: s.root,
      stdin: null,
      env: {
        PATH: process.env.PATH,
        HOME: s.home,
        ZOD_DATA_DIR: s.data,
        ZOD_CONFIG_DIR: s.config,
        ZOD_APP_PATH: bundle,
        ZOD_UNINSTALL_DATA: 'no',
      },
    })
    expect(existsSync(s.data)).toBe(false)
    expect(existsSync(s.config)).toBe(false)
  })
})
