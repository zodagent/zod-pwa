import { describe, expect, test } from 'bun:test'
import { detectEnv } from '../../src/client/three/canvas/daemonSetup.js'
import { adoptable, gateView, MIN_API, shouldGate } from '../../src/client/three/splashGate.js'

const win = (search = '', { hub = true } = {}) => ({ location: { search }, __zodBrowserHub: hub ? {} : undefined })

const linux = detectEnv({
  userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0 Safari/537.36',
  platform: 'Linux x86_64',
})
const mac = detectEnv({
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/130.0 Safari/537.36',
  platform: 'MacIntel',
})
const windows = detectEnv({
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/130.0 Chrome/130.0',
  platform: 'Win32',
})
const firefox = detectEnv({
  userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0',
  platform: 'Linux x86_64',
})
const phone = detectEnv({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile', platform: 'Linux armv8l' })

const up = {
  running: true,
  paired: true,
  version: '0.9.13',
  apiLevel: 2,
  os: 'linux',
  arch: 'amd64',
  extension: { connected: true, name: 'Chrome', version: '1.19.7' },
}
const ids = (v) => v.steps.map((s) => `${s.id}:${s.state}`)

describe('the setup knows the machine', () => {
  test('operating system and browser come from the page', () => {
    expect([linux.os, linux.chromium, linux.browser]).toEqual(['linux', true, 'Chrome'])
    expect([mac.os, mac.osName]).toEqual(['mac', 'macOS'])
    expect([windows.os, windows.browser, windows.chromium]).toEqual(['windows', 'Edge', true])
    expect([firefox.os, firefox.chromium, firefox.browser]).toEqual(['linux', false, 'Firefox'])
    expect([phone.os, phone.mobile, phone.chromium]).toEqual(['android', true, false])
  })
})

describe('splash gate: when the page waits', () => {
  test('on a normal page with the browser hub, always; the developer switches turn it off', () => {
    expect(shouldGate(win())).toBe(true)
    expect(shouldGate(win('?gate=off'))).toBe(false)
    expect(shouldGate(win('?x=1&hub=browser'))).toBe(false)
    expect(shouldGate(win('?hub=server'))).toBe(false)
    expect(shouldGate(win('', { hub: false }))).toBe(false)
  })

  test('there is no way to skip the daemon from the page any more', async () => {
    const src = await Bun.file(new URL('../../src/client/three/splashGate.js', import.meta.url)).text()
    expect(src).not.toContain('Skip for now')
    expect(src).not.toContain('gateSkip')
  })

  test('a pairing another tab made is taken in only while this one is unpaired', () => {
    const secrets = JSON.stringify({ daemon: '{"port":8785,"token":"t"}' })
    expect(adoptable({ running: true, paired: false }, secrets)).toBe(true)
    expect(adoptable({ running: true, paired: true }, secrets)).toBe(false)
    expect(adoptable({ running: false }, secrets)).toBe(false)
    expect(adoptable({ running: true, paired: false }, '{}')).toBe(false)
    expect(adoptable({ running: true, paired: false }, 'not json')).toBe(false)
  })
})

describe('splash gate: what it shows', () => {
  test('nothing known yet: a quiet checking state, no steps', () => {
    const v = gateView(null)
    expect(v.phase).toBe('checking')
    expect(v.steps).toEqual([])
  })

  test('no daemon: the install line for this system is the current step, the rest wait', () => {
    const v = gateView({ running: false }, { env: linux })
    expect(v.phase).toBe('install')
    expect(ids(v)).toEqual(['daemon:now', 'login:wait', 'password:wait', 'extension:wait'])
    expect(v.steps[0].cmd).toContain('install.sh | sh')
    expect(v.steps[0].detail).toContain('terminal')
  })

  test('Windows gets PowerShell, macOS a Terminal', () => {
    const w = gateView({ running: false }, { env: windows })
    expect(w.steps[0].cmd).toContain('install.ps1 | iex')
    expect(w.steps[0].detail).toContain('PowerShell')
    const m = gateView({ running: false }, { env: mac })
    expect(m.steps[0].cmd).toContain('install.sh | sh')
    expect(m.steps[0].detail).toContain('Terminal')
  })

  test('a phone is told to open Zod on a computer', () => {
    const v = gateView({ running: false }, { env: phone })
    expect(v.phase).toBe('unsupported')
    expect(v.steps).toEqual([])
  })

  test('a daemon that runs and has a password: log in with it; the step has the one input', () => {
    const v = gateView(
      { running: true, paired: false, password: true, version: '0.9.14', os: 'darwin', arch: 'arm64', apiLevel: 3 },
      { env: mac },
    )
    expect(v.phase).toBe('login')
    expect(ids(v)).toEqual(['daemon:done', 'login:now', 'password:done', 'extension:wait'])
    expect(v.steps[0].detail).toContain('v0.9.14 · macOS (ARM64)')
    expect(v.steps[1].field).toBe('login')
    expect(v.steps[1].detail).toContain('password')
    expect(v.canRemote).toBe(true)
  })

  test('a fresh daemon with no password: the one-time code logs in first, the password comes right after', () => {
    const fresh = { running: true, paired: false, password: false, apiLevel: 3 }
    const login = gateView(fresh, { env: linux })
    expect(login.phase).toBe('login')
    expect(login.steps[1].detail).toContain('pairing code')
    expect(login.steps[2]).toMatchObject({ id: 'password', state: 'wait' })
    const set = gateView({ ...fresh, paired: true }, { env: linux })
    expect(set.phase).toBe('password')
    expect(ids(set)).toEqual(['daemon:done', 'login:done', 'password:now', 'extension:wait'])
    expect(set.steps[2].field).toBe('password')
    expect(set.steps[2].detail).toContain('12 characters')
  })

  test('a daemon too old to say whether it has a password is not asked for one', () => {
    expect(gateView({ ...up, password: undefined, extension: { connected: true } }, { env: linux }).phase).toBe('ready')
  })

  test('logged in with a password set but no extension: the extension step holds the page and has the one button', () => {
    const v = gateView({ ...up, extension: { connected: false } }, { env: linux })
    expect(v.phase).toBe('extension')
    expect(ids(v)).toEqual(['daemon:done', 'login:done', 'password:done', 'extension:now'])
    expect(v.steps[3].action.id).toBe('extension')
    expect(v.canSkipExt).toBe(false)
  })

  test('the way past the extension: at once where it cannot work, after a wait where it can', () => {
    const none = { ...up, extension: { connected: false } }
    expect(gateView(none, { env: firefox }).canSkipExt).toBe(true)
    expect(gateView(none, { env: firefox }).steps[3].action).toBeUndefined()
    expect(gateView(none, { env: linux, waited: 10000 }).canSkipExt).toBe(false)
    expect(gateView(none, { env: linux, waited: 60000 }).canSkipExt).toBe(true)
    expect(gateView(none, { env: linux, noExt: true }).phase).toBe('ready')
  })

  test('running, logged in, password set and the extension connected lets the page in', () => {
    expect(gateView(up, { env: linux }).phase).toBe('ready')
  })

  test('a daemon older than this page works but is told to update', () => {
    const v = gateView({ ...up, apiLevel: 2, extension: { connected: false } }, { env: linux })
    expect(v.steps[0].detail).toContain('zod-daemon update')
    expect(MIN_API).toBeGreaterThanOrEqual(3)
  })

  test('the daemon lost after the app was open: start it, with the install line as the other way', () => {
    const v = gateView({ running: false }, { env: linux, lost: true })
    expect(v.phase).toBe('install')
    expect(v.headline).toContain('not running')
    expect(v.steps[0].cmd).toBe('zod-daemon start')
    expect(v.steps[0].alt).toContain('install.sh')
  })
})

describe('splash gate: a daemon on another computer', () => {
  const remoteUp = { ...up, remote: 'https://home.example.com' }
  test('the install and connect screens offer it; the extension screen does not need it', () => {
    expect(gateView({ running: false }, { env: linux }).canRemote).toBe(true)
    expect(gateView({ running: true, paired: false, password: true }, { env: linux }).canRemote).toBe(true)
    expect(gateView({ ...up, extension: { connected: false } }, { env: linux }).canRemote).toBe(false)
  })

  test('connected to one: the first step says so, with the address', () => {
    const v = gateView({ ...remoteUp, extension: { connected: false } }, { env: linux })
    expect(v.steps[0].title).toContain('another computer')
    expect(v.steps[0].detail).toContain('https://home.example.com')
    expect(v.phase).toBe('extension')
  })

  test('the extension belongs on that computer, so the way past it is offered at once', () => {
    const v = gateView({ ...remoteUp, extension: { connected: false } }, { env: linux })
    expect(v.canSkipExt).toBe(true)
    expect(v.steps[3].detail).toContain("daemon's computer")
    expect(v.steps[3].action.id).toBe('extension')
  })

  test('when it does not answer: no install line for this computer, a way back to a local daemon', () => {
    const v = gateView({ running: false, paired: true, remote: 'https://home.example.com' }, { env: linux, lost: true })
    expect(v.phase).toBe('install')
    expect(v.steps[0].cmd).toBeUndefined()
    expect(v.steps[0].action.id).toBe('unlink')
    expect(v.steps[0].detail).toContain('https://home.example.com')
  })
})
