import { afterAll, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { crc32, extensionVersion, extensionZip } from '../../src/server/agent/browser-ext.js'

const DIR = join(import.meta.dir, '../../extension/chrome')
const manifest = JSON.parse(readFileSync(join(DIR, 'manifest.json'), 'utf8'))
const was = { ZOD_DATA_DIR: process.env.ZOD_DATA_DIR }

describe('the extension, handed out by the app', () => {
  test('crc32 is the standard one', () => {
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926)
  })
  test('the zip holds every file under one folder, with the right entry count', () => {
    const z = extensionZip()
    expect(z.readUInt32LE(0)).toBe(0x04034b50)
    const end = z.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
    expect(z.readUInt16LE(end + 10)).toBeGreaterThan(10) // entries
    const names = z.toString('latin1')
    for (const f of [
      'zod-browser/manifest.json',
      'zod-browser/background.js',
      'zod-browser/sidepanel.html',
      'zod-browser/ticker.js',
      'zod-browser/icons/icon32.png',
    ])
      expect(names).toContain(f)
  })
  test("the version the app reports is the manifest's", () => {
    expect(extensionVersion()).toBe(manifest.version)
  })
})

describe('the manifest wires the pieces', () => {
  test('every file it names exists', () => {
    const files = [
      manifest.background.service_worker,
      manifest.side_panel.default_path,
      manifest.action.default_popup,
      ...manifest.content_scripts.flatMap((c) => c.js),
      ...manifest.web_accessible_resources.flatMap((w) => w.resources),
    ]
    for (const f of files) expect(() => readFileSync(join(DIR, f))).not.toThrow()
  })
  test('it asks for the side panel and menus, and puts the page tab on every site', () => {
    expect(manifest.permissions).toEqual(expect.arrayContaining(['sidePanel', 'contextMenus', 'scripting', 'tabs']))
    expect(manifest.content_scripts[0].matches).toEqual(['<all_urls>'])
    expect(manifest.manifest_version).toBe(3)
  })
})

describe('the extension travels inside the app and is written out for Chrome', () => {
  test('the committed pack is exactly what extension/chrome holds (run bun run extension:pack after editing it)', async () => {
    const { buildPack } = await import('../../buildScripts/pack-extension.mjs')
    const committed = readFileSync(join(import.meta.dir, '../../src/server/agent/extension-pack.js'), 'utf8')
    expect(buildPack()).toBe(committed)
  })
  test('the zip from the pack has the same files as the zip from the folder', async () => {
    const { extensionZip } = await import('../../src/server/agent/browser-ext.js')
    // the pack also carries the bridge (extension/bridge), which sits in a folder of its own in the source: the same files, with it beside them
    const { cpSync, mkdtempSync, mkdirSync, copyFileSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const dir = mkdtempSync(join(tmpdir(), 'zod-ext-zip-'))
    cpSync(DIR, dir, { recursive: true })
    mkdirSync(join(dir, 'bridge'))
    copyFileSync(join(DIR, '../bridge/zod-browser-bridge.mjs'), join(dir, 'bridge', 'zod-browser-bridge.mjs'))
    expect(extensionZip().equals(extensionZip(dir))).toBe(true)
  })
  test('the setup writes the folder, is a no-op the second time, and drops files that are no longer part of it', async () => {
    const { mkdtempSync, writeFileSync, existsSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { ensureExtensionFolder, setupExtension } = await import('../../src/server/agent/browser-ext.js')
    const dir = join(mkdtempSync(join(tmpdir(), 'zod-ext-')), 'zod-browser')
    const first = ensureExtensionFolder(dir)
    expect(first.changed).toBeGreaterThan(10)
    expect(JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')).version).toBe(manifest.version)
    expect(existsSync(join(dir, 'icons', 'icon128.png'))).toBe(true)
    expect(ensureExtensionFolder(dir).changed).toBe(0)
    writeFileSync(join(dir, 'old-file.js'), 'x')
    writeFileSync(join(dir, 'background.js'), 'edited')
    expect(ensureExtensionFolder(dir).changed).toBe(2) // one removed, one put back
    expect(existsSync(join(dir, 'old-file.js'))).toBe(false)
    process.env.ZOD_DATA_DIR = join(dir, 'data')
    const r = setupExtension({ open: false, reveal: false })
    expect(r).toMatchObject({ ok: true, chrome: false, revealed: false, version: manifest.version })
    expect(r.path).toBe(join(dir, 'data', 'browser-extension', 'zod-browser'))
    expect(existsSync(join(r.path, 'manifest.json'))).toBe(true)
  })
  test('browsers are looked for where each system keeps them, and each has its own extensions page', async () => {
    const { installedBrowsers } = await import('../../src/server/agent/browser-ext.js')
    expect(installedBrowsers('win32', {}, () => false)).toEqual([])
    const slash = (p) => p.replace(/\\/g, '/') // the paths are joined with this system's separator
    const win = new Set([
      'C:/Users/a/AppData/Local/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    ])
    const found = installedBrowsers(
      'win32',
      { LOCALAPPDATA: 'C:/Users/a/AppData/Local', 'PROGRAMFILES(X86)': 'C:/Program Files (x86)' },
      (p) => win.has(slash(p)),
    )
    expect(found.map((b) => [b.id, b.page])).toEqual([
      ['chrome', 'chrome://extensions'],
      ['edge', 'edge://extensions'],
    ])
    const mac = installedBrowsers('darwin', {}, (p) => p === '/Applications/Brave Browser.app')
    expect(mac).toHaveLength(1)
    expect([mac[0].cmd, mac[0].args(mac[0].page)]).toEqual(['open', ['-a', 'Brave Browser', 'brave://extensions']])
    const linux = installedBrowsers('linux', {}, (p) => p === '/usr/bin/vivaldi')
    expect(linux.map((b) => b.id)).toEqual(['vivaldi'])
  })
  test('the routes: the zip, and the one-call setup', async () => {
    const { extensionRoute } = await import('../../src/server/agent/browser-ext.js')
    expect((await extensionRoute({ method: 'GET', seg: ['browser', 'extension.zip'] })).zip.readUInt32LE(0)).toBe(
      0x04034b50,
    )
    const out = await extensionRoute({
      method: 'POST',
      seg: ['browser', 'extension', 'setup'],
      body: async () => ({ open: false, reveal: false }),
    })
    expect(out.json.ok).toBe(true)
    // the key the side panel's frame loads the app with: the one the window uses
    const { WINDOW_TOKEN } = await import('../../src/server/hub/origin-guard.js')
    expect((await extensionRoute({ method: 'GET', seg: ['browser', 'frame'] })).json).toEqual({
      ok: true,
      token: WINDOW_TOKEN,
    })
    expect(await extensionRoute({ method: 'GET', seg: ['browser', 'nothing'] })).toBeNull()
  })
})

describe('pictures of a window that is behind, and the permission for them', () => {
  test('the debugger permission is optional (the person gives it in the popup), never asked at install', () => {
    expect(manifest.permissions).not.toContain('debugger')
    expect(manifest.optional_permissions).toEqual(['debugger'])
    expect(readFileSync(join(DIR, 'popup.js'), 'utf8')).toContain("permissions.request({ permissions: ['debugger'] })")
  })

  const withChrome = async (focused, granted, run) => {
    const calls = []
    globalThis.chrome = {
      windows: { get: async () => ({ focused, width: 0, height: 0 }) },
      permissions: { contains: async () => granted },
      debugger: {
        attach: async () => calls.push('attach'),
        sendCommand: async (_t, m) => {
          calls.push(m)
          return { data: 'QUJD' }
        },
        detach: async () => calls.push('detach'),
      },
      tabs: {
        captureVisibleTab: async () => {
          calls.push('captureVisibleTab')
          return 'data:image/jpeg;base64,VIS'
        },
      },
      scripting: { executeScript: async () => [] },
    }
    try {
      return { out: await run(await import('../../extension/chrome/window-shot.js')), calls }
    } finally {
      delete globalThis.chrome
    }
  }

  test('a window in front is photographed with captureVisibleTab, never the debugger', async () => {
    const { out, calls } = await withChrome(true, true, (m) => m.windowShot({ id: 1, windowId: 2 }))
    expect(out.data).toBe('data:image/jpeg;base64,VIS')
    expect(calls).toEqual(['captureVisibleTab'])
  })

  test('a window behind uses the debugging protocol when the person allowed it, and detaches again', async () => {
    const { out, calls } = await withChrome(false, true, (m) => m.windowShot({ id: 1, windowId: 2 }))
    expect(out.data).toBe('data:image/jpeg;base64,QUJD')
    expect(calls).toEqual(['attach', 'Page.captureScreenshot', 'detach'])
  })

  test('a window behind without the permission still tries captureVisibleTab (the caller then explains), and canDebug says false', async () => {
    const { out, calls } = await withChrome(false, false, async (m) => ({
      shot: await m.windowShot({ id: 1, windowId: 2 }),
      can: await m.canDebug(),
      front: await m.isFront({ windowId: 2 }),
    }))
    expect(calls).toEqual(['captureVisibleTab'])
    expect(out.can).toBe(false)
    expect(out.front).toBe(false)
  })
})

afterAll(() => {
  for (const [k, v] of [['ZOD_DATA_DIR', was.ZOD_DATA_DIR]]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
