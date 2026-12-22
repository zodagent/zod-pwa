// The launch-time auto-updater, with a stand-in for Electrobun's Updater (the real one only exists in the installed app).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { baseUrl, fetchManifest } from '../../../src/server/desktop/github-release.js'
import { cmp, isInstalled, startUpdater } from '../../../src/server/desktop/updater.js'

function fakeUpdater({ update = { updateAvailable: true, version: '9.9.9' }, failDownload = false } = {}) {
  const calls = []
  let cb = null
  return {
    calls,
    getLocalInfo: async () => ({ channel: 'stable' }),
    onStatusChange: (f) => {
      cb = f
    },
    checkForUpdate: async () => update,
    downloadUpdate: async () => {
      calls.push('download')
      cb?.({ status: 'download-progress', details: { progress: 40 } })
      if (failDownload) throw new Error('boom')
      cb?.({ status: 'download-progress', details: { progress: 100 } })
    },
    applyUpdate: async () => {
      calls.push('apply')
      cb?.({ status: 'launching-new-version' })
    },
  }
}
const mk = (u, v = '2.0.3') => startUpdater(v, { autoCheck: false, loadUpdater: async () => u })

describe('version compare', () => {
  test('orders versions numerically', () => {
    expect(cmp('2.0.10', '2.0.9')).toBe(1)
    expect(cmp('2.0.3', '2.0.3')).toBe(0)
    expect(cmp('2.0.3', '2.1.0')).toBe(-1)
  })
})

describe('updater.check', () => {
  test('reports a newer build', async () => {
    const u = mk(fakeUpdater())
    expect(await u.check()).toMatchObject({ available: true, version: '9.9.9' })
    expect(u.getStatus().state).toBe('available')
  })
  test('a different build that is not a higher version is not an update (no rollbacks)', async () => {
    expect((await mk(fakeUpdater({ update: { updateAvailable: true, version: '2.0.3' } })).check()).available).toBe(
      false,
    )
  })
  test('already on the latest build', async () => {
    expect((await mk(fakeUpdater({ update: { updateAvailable: false, version: '9.9.9' } })).check()).available).toBe(
      false,
    )
  })
  test('not an installed app (dev run, browser server): nothing to update', async () => {
    expect((await mk(null).check()).available).toBe(false)
  })
  test('offline never throws and never offers an update', async () => {
    const bad = fakeUpdater()
    bad.checkForUpdate = async () => {
      throw new Error('network down')
    }
    const u = mk(bad)
    expect((await u.check()).available).toBe(false)
    expect(u.getStatus().state).toBe('idle')
  })
  test('ZOD_NO_UPDATE switches it off', async () => {
    process.env.ZOD_NO_UPDATE = '1'
    expect((await mk(fakeUpdater()).check()).disabled).toBe(true)
    delete process.env.ZOD_NO_UPDATE
  })
})

describe('web server / dev run (no installer)', () => {
  const mkWeb = (disk, v = '2.0.6') =>
    startUpdater(v, {
      autoCheck: false,
      loadUpdater: async () => null,
      diskVersion: () => disk,
      restartApp: () => false,
    })
  test('code on disk is newer than the running server: says to restart', async () => {
    const u = mkWeb('2.0.7')
    expect(await u.check()).toMatchObject({ available: false, restart: true, version: '2.0.7' })
    expect(u.getStatus().state).toBe('restart')
  })
  test('same version, or no checkout: nothing to say', async () => {
    expect((await mkWeb('2.0.6').check()).restart).toBe(false)
    expect((await mkWeb(null).check()).restart).toBe(false)
  })
  test('apply for a restart starts the app again; with no launcher it says so (no installer to run)', async () => {
    const u = mkWeb('2.0.7')
    await u.check()
    await u.apply()
    expect(u.getStatus().state).toBe('error') // a test run has no app bundle to start again
  })
})

describe('updater.apply', () => {
  test('downloads, then installs and relaunches through Electrobun', async () => {
    const f = fakeUpdater()
    const u = mk(f)
    await u.check()
    await u.apply()
    expect(f.calls).toEqual(['download', 'apply'])
    expect(u.getStatus()).toMatchObject({ state: 'updated', progress: 1 })
  })
  test('restart:false (closing splash) only downloads; the next launch installs it', async () => {
    const f = fakeUpdater()
    const u = mk(f)
    await u.check()
    await u.apply({ restart: false })
    expect(f.calls).toEqual(['download'])
    expect(u.getStatus().state).toBe('updated')
  })
  test('a failed download is an error the splash can show, never a throw', async () => {
    const u = mk(fakeUpdater({ failDownload: true }))
    await u.check()
    await u.apply()
    expect(u.getStatus()).toMatchObject({ state: 'error' })
    expect(u.getStatus().error).toMatch(/boom/)
  })
  test('does nothing without a check that found an update', async () => {
    const f = fakeUpdater()
    await mk(f).apply()
    expect(f.calls).toEqual([])
  })
})

describe('version manifest', () => {
  let server
  let body = { version: '9.9.9' }
  beforeAll(() => {
    server = Bun.serve({ port: 0, fetch: () => (body ? Response.json(body) : new Response('x', { status: 503 })) })
    process.env.ZOD_UPDATE_BASE = `http://127.0.0.1:${server.port}/dl/`
  })
  afterAll(() => {
    server.stop(true)
    delete process.env.ZOD_UPDATE_BASE
  })
  test('reads the latest version', async () => {
    expect((await fetchManifest()).version).toBe('9.9.9')
  })
  test('rejects a manifest with no version, and a host that is down', async () => {
    body = { nope: 1 }
    await expect(fetchManifest()).rejects.toThrow(/no version/)
    body = null
    await expect(fetchManifest()).rejects.toThrow(/503/)
  })
  test('points at the public builds repo by default', () => {
    const keep = process.env.ZOD_UPDATE_BASE
    delete process.env.ZOD_UPDATE_BASE
    expect(baseUrl()).toBe('https://github.com/zodagent/zod-releases/releases/latest/download')
    process.env.ZOD_UPDATE_BASE = keep
  })
})

describe('content updates through the updater', () => {
  // the installer has nothing new; the release machine published new content (the same code for every system)
  const noInstaller = () => fakeUpdater({ update: { updateAvailable: false } })
  function fakeContent({ installed = null } = {}) {
    const calls = []
    return {
      calls,
      store: { state: () => ({ current: installed }) },
      check: async () => ({ kind: 'content', manifest: { version: '2.6.1', notes: 'Faster start' } }),
      download: async (m, onProgress) => {
        calls.push(`download ${m.version}`)
        onProgress(0.5)
        installed = m.version
      },
    }
  }
  const mkc = (content, restarts = []) =>
    startUpdater('2.6.0', {
      autoCheck: false,
      loadUpdater: async () => noInstaller(),
      content,
      restartApp: () => restarts.push('restart'),
    })

  test('new content shows up as an available update with its notes', async () => {
    const r = await mkc(fakeContent()).check()
    expect(r.available).toBe(true)
    expect(r.version).toBe('2.6.1')
    expect(r.kind).toBe('content')
    expect(r.notes).toBe('Faster start')
  })
  test('apply downloads it and restarts the app', async () => {
    const c = fakeContent()
    const restarts = []
    const u = mkc(c, restarts)
    await u.check()
    await u.apply({ restart: true })
    expect(c.calls).toEqual(['download 2.6.1'])
    expect(restarts).toEqual(['restart'])
    expect(u.getStatus().state).toBe('updated')
  })
  test('a quiet download does not restart; a later check says it only needs a restart and downloads nothing again', async () => {
    const c = fakeContent()
    const restarts = []
    const u = mkc(c, restarts)
    await u.check()
    await u.apply({ restart: false })
    expect(restarts).toEqual([])
    await u.check()
    expect(u.getStatus().state).toBe('restart')
    await u.apply({ restart: true })
    expect(c.calls).toEqual(['download 2.6.1'])
    expect(restarts).toEqual(['restart'])
  })
  test('no content source (a dev run) means no content update', async () => {
    const r = await mkc(null).check()
    expect(r.available).toBe(false)
  })
})

describe('"Restart now"', () => {
  test('says so when the app cannot start itself again, instead of doing nothing', async () => {
    // the code on disk is newer than the running code and this is not an installed app (no launcher)
    const u = startUpdater('2.0.0', {
      autoCheck: false,
      loadUpdater: async () => null,
      diskVersion: () => '2.1.0',
      restartApp: () => false,
    })
    expect((await u.check()).restart).toBe(true)
    await u.apply({ restart: true })
    expect(u.getStatus().state).toBe('error')
    expect(u.getStatus().error).toContain('open it again')
  })
})

describe('relaunch', () => {
  test('never starts a launcher that is not inside an installed Zod', async () => {
    const { relaunch } = await import('../../../src/server/desktop/content-updater.js')
    let quit = 0
    expect(relaunch({ exec: process.execPath, env: {}, quit: () => quit++ })).toBe(false)
    expect(quit).toBe(0)
  })
  test('under the dev watcher (dev:browser) a restart ends this server and the watcher starts a fresh one', async () => {
    const { relaunch } = await import('../../../src/server/desktop/content-updater.js')
    let quit = 0
    expect(relaunch({ env: { ZOD_DEV_BROWSER: '1' }, quit: () => quit++ })).toBe(true)
    await new Promise((r) => setTimeout(r, 200))
    expect(quit).toBe(1)
  })
})

describe('a content update restarts the app by itself, when nothing is running', () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  function setup({ busy }) {
    let installed = null
    const restarts = []
    const content = {
      store: { state: () => ({ current: installed }) },
      check: async () => ({ kind: 'content', manifest: { version: '2.6.1', notes: 'x' } }),
      download: async (m) => {
        installed = m.version
      },
    }
    const u = startUpdater('2.6.0', {
      autoCheck: true,
      firstCheckMs: 5,
      retryMs: 15,
      noticeMs: 5,
      settleMs: 5,
      loadUpdater: async () => ({ checkForUpdate: async () => ({ updateAvailable: false }) }),
      content,
      isBusy: busy,
      restartApp: () => restarts.push('restart'),
    })
    return { u, restarts }
  }
  test('downloads, shows "installing", then restarts', async () => {
    const { u, restarts } = setup({ busy: () => false })
    await sleep(250)
    expect(restarts).toEqual(['restart'])
    expect(u.getStatus().state).toBe('installing')
  })
  test('waits while a chat is answering, then restarts', async () => {
    let busy = true
    const { restarts } = setup({ busy: () => busy })
    await sleep(250)
    expect(restarts).toEqual([]) // downloaded, but a chat is open
    busy = false
    await sleep(300)
    expect(restarts).toEqual(['restart'])
  })
  test('a routine the server started keeps it waiting too', async () => {
    const { setRunActive } = await import('../../../src/server/hub/activity.js')
    setRunActive('r1', true)
    const { restarts } = setup({ busy: () => false })
    await sleep(250)
    expect(restarts).toEqual([])
    setRunActive('r1', false)
    await sleep(300)
    expect(restarts).toEqual(['restart'])
  })
  test('ZOD_NO_AUTO_RESTART leaves the restart to the person', async () => {
    process.env.ZOD_NO_AUTO_RESTART = '1'
    const { restarts, u } = setup({ busy: () => false })
    await sleep(250)
    delete process.env.ZOD_NO_AUTO_RESTART
    expect(restarts).toEqual([])
    expect(['updated', 'restart']).toContain(u.getStatus().state)
  })
})

describe('"Restart now" on "Update installed"', () => {
  test('a downloaded update (the card says "Update installed") restarts the app when the button is pressed', async () => {
    const restarts = []
    const content = {
      store: { state: () => ({ current: null }) },
      check: async () => ({ kind: 'content', manifest: { version: '2.6.1', notes: '' } }),
      download: async () => {},
    }
    const u = startUpdater('2.6.0', {
      autoCheck: false,
      loadUpdater: async () => ({ checkForUpdate: async () => ({ updateAvailable: false }) }),
      content,
      restartApp: () => restarts.push('restart'),
    })
    await u.check()
    await u.apply({ restart: false }) // the background download: the card now says "Update installed"
    expect(u.getStatus().state).toBe('updated')
    await u.apply({ restart: true }) // the button
    expect(restarts).toEqual(['restart'])
  })
})

describe('an installer channel that cannot be reached is not an error while the content channel answers', () => {
  const brokenInstaller = () =>
    fakeUpdater({ update: { updateAvailable: false, error: 'Failed to fetch update info' } })
  const content = (lastOk) => ({
    lastOk,
    store: { state: () => ({ current: null }) },
    check: async () => null, // nothing newer
    download: async () => {},
  })
  const run = (c) =>
    startUpdater('2.6.0', {
      autoCheck: false,
      loadUpdater: async () => brokenInstaller(),
      content: c,
      restartApp: () => {},
    })

  test('content says up to date, installer unreachable: up to date, no error', async () => {
    const r = await run(content(true)).check()
    expect(r.available).toBe(false)
    expect(r.error).toBe(null)
  })
  test('neither channel could answer: the error is reported', async () => {
    const r = await run(content(false)).check()
    expect(r.available).toBe(false)
    expect(r.error).toContain('Failed to fetch update info')
  })
})

test('only an installed build is asked for updates: a dev run or the web server reads empty local info', () => {
  expect(isInstalled({ identifier: '', channel: '', version: '', hash: '', baseUrl: '', name: '' })).toBe(false)
  expect(isInstalled({ channel: 'dev', baseUrl: 'https://x/' })).toBe(false)
  expect(isInstalled({ channel: 'stable', baseUrl: '' })).toBe(false)
  expect(isInstalled(null)).toBe(false)
  expect(
    isInstalled({ channel: 'stable', baseUrl: 'https://github.com/zodagent/zod-releases/releases/latest/download/' }),
  ).toBe(true)
})
