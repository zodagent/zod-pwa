import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { detectSession, PORTAL_SHOT, planAction, runSteps } from '../../../src/server/desktop/computer/driver.js'
import { applySetup, setupPlan, undoSetup } from '../../../src/server/desktop/computer/setup.js'

const was = { ZOD_DATA_DIR: process.env.ZOD_DATA_DIR }
const all = () => true
const only =
  (...names) =>
  (n) =>
    names.includes(n)

describe('detectSession', () => {
  test('tells the desktops apart', () => {
    expect(detectSession({ platform: 'win32', env: {} })).toBe('windows')
    expect(detectSession({ platform: 'darwin', env: {} })).toBe('macos')
    expect(detectSession({ platform: 'linux', env: { XDG_SESSION_TYPE: 'wayland' } })).toBe('wayland')
    expect(detectSession({ platform: 'linux', env: { DISPLAY: ':0' } })).toBe('x11')
    expect(detectSession({ platform: 'linux', env: {} })).toBe('unknown')
  })
})

describe('planAction', () => {
  test('x11 click is argument lists, never a shell string', () => {
    const steps = planAction('click', { x: 10.4, y: 20, double: true }, { session: 'x11', have: all })
    expect(steps.map((s) => s.cmd)).toEqual([
      ['xdotool', 'mousemove', '10', '20'],
      ['xdotool', 'click', '--repeat', '2', '1'],
    ])
  })
  test('text that looks like a command stays one argument', () => {
    const [s] = planAction('type', { text: '$(rm -rf ~); echo' }, { session: 'x11', have: all })
    expect(s.cmd.at(-1)).toBe('$(rm -rf ~); echo')
    expect(s.cmd).toHaveLength(6)
  })
  test('windows passes text through the environment, not the script', () => {
    const [s] = planAction('type', { text: "'; Remove-Item x" }, { session: 'windows' })
    expect(s.env.ZOD_TEXT).toBe("'; Remove-Item x")
    expect(s.cmd.join(' ')).not.toContain('Remove-Item')
  })
  test('wayland picks the tools that exist and says what is missing', () => {
    expect(
      planAction('screenshot', { path: '/x.png' }, { session: 'wayland', have: only('grim'), desktop: 'sway' })[0].cmd,
    ).toEqual(['grim', '/x.png'])
    expect(
      planAction('type', { text: 'hi' }, { session: 'wayland', have: only('wtype'), desktop: 'sway' })[0].cmd[0],
    ).toBe('wtype')
    expect(() => planAction('click', { x: 1, y: 1 }, { session: 'wayland', have: only('grim') })).toThrow(
      'ydotool is needed',
    )
    expect(() => planAction('screenshot', {}, { session: 'wayland', have: () => false })).toThrow('screenshot tool')
  })
  test('GNOME on Wayland takes its screenshot through the desktop portal and types with ydotool', () => {
    const [s] = planAction(
      'screenshot',
      { path: '/x.png' },
      { session: 'wayland', have: only('gdbus', 'grim'), desktop: 'ubuntu:GNOME' },
    )
    expect(s.cmd).toEqual([PORTAL_SHOT, '/x.png'])
    expect(
      planAction('type', { text: 'hi' }, { session: 'wayland', have: all, desktop: 'ubuntu:GNOME' })[0].cmd[0],
    ).toBe('ydotool')
  })
  test('wayland key presses and releases in the right order', () => {
    const [s] = planAction('key', { key: 'ctrl+c' }, { session: 'wayland', have: all })
    expect(s.cmd).toEqual(['ydotool', 'key', '29:1', '46:1', '46:0', '29:0'])
  })
  test('bad input is refused', () => {
    expect(() => planAction('click', { x: 'a', y: 1 }, { session: 'x11', have: all })).toThrow('x must be')
    expect(() => planAction('click', { x: 1e9, y: 1 }, { session: 'x11', have: all })).toThrow('within')
    expect(() => planAction('type', { text: 'a'.repeat(2001) }, { session: 'x11', have: all })).toThrow('at most')
    expect(() => planAction('key', { key: 'ctrl+nonsense' }, { session: 'x11', have: all })).toThrow('unknown key')
    expect(() => planAction('format', {}, { session: 'x11', have: all })).toThrow('unknown action')
    expect(() => planAction('click', { x: 1, y: 1 }, { session: 'unknown', have: all })).toThrow('no desktop')
  })
})

describe('runSteps', () => {
  test('stops at the first failure', async () => {
    const seen = []
    const r = await runSteps([{ cmd: ['a'] }, { cmd: ['b'] }, { cmd: ['c'] }], async (cmd) => {
      seen.push(cmd[0])
      return { code: cmd[0] === 'b' ? 1 : 0, out: '', err: 'no' }
    })
    expect(r.ok).toBe(false)
    expect(seen).toEqual(['a', 'b'])
  })
})

describe('setup', () => {
  const base = {
    session: 'wayland',
    have: () => false,
    manager: 'apt',
    desktop: 'ubuntu:GNOME',
    home: mkdtempSync(join(tmpdir(), 'zod-cs-')),
    exists: () => false,
  }
  test('looking at the plan changes nothing and lists every change', () => {
    const items = setupPlan(base)
    expect(items.map((i) => i.id)).toEqual(['packages', 'uinput', 'service'])
    expect(items[0].what).toContain('ydotool')
    expect(items[0].what).not.toContain('grim')
    expect(items.find((i) => i.id === 'service').root).toBe(false)
    expect(setupPlan({ ...base, desktop: 'sway' })[0].what).toContain('grim')
    expect(setupPlan({ ...base, session: 'x11' }).map((i) => i.id)).toEqual(['packages'])
    expect(setupPlan({ ...base, have: all, exists: () => true })).toEqual([])
  })
  test('only the chosen items run, and undo reverses just those', async () => {
    process.env.ZOD_DATA_DIR = mkdtempSync(join(tmpdir(), 'zod-cs-data-'))
    const ran = []
    const spawn = async (cmd) => {
      ran.push(cmd.join(' '))
      return { code: 0, err: '' }
    }
    const r = await applySetup(setupPlan(base), ['service'], spawn)
    expect(r.done).toEqual(['service'])
    expect(ran.some((c) => c.includes('apt-get'))).toBe(false)
    ran.length = 0
    expect((await undoSetup(spawn)).undone).toEqual(['service'])
    expect(ran).toEqual(['systemctl --user disable --now zod-ydotoold.service'])
  })
})

afterAll(() => {
  for (const [k, v] of [['ZOD_DATA_DIR', was.ZOD_DATA_DIR]]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
