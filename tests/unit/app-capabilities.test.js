// The app as capabilities of the zod object: a routine can change the theme and the wallpaper, read the folders and their own settings, and
// ring the bell, but never the settings that are the person's alone.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { scopeData } from './fixtures/scope-data.js'

const root = mkdtempSync(join(tmpdir(), 'zod-app-cap-'))
const scope = scopeData(root)
const { createRegistry } = await import('../../src/shared/capability/kernel.js')
const { createZod } = await import('../../src/zod/index.js')
const { capabilitiesFromRegistry } = await import('../../src/zod/registry.js')
const { registerAppCapabilities } = await import('../../src/server/schedules/app-capabilities.js')
const { appSettings } = await import('../../src/server/core/settings.js')
const { removeAllRuns } = await import('../../src/server/chat/chat-files.js')
scope.loaded()
beforeAll(scope.enter)
afterAll(scope.leave)

const app = (yes = true) => {
  const reg = createRegistry()
  registerAppCapabilities(reg)
  return createZod({
    capabilities: capabilitiesFromRegistry(reg, { source: 'routine', ...(yes ? { ask: () => true } : {}) }),
  }).capabilities.app
}

describe('zod.app', () => {
  test('a routine sets the theme and the wallpaper through settings, and reads them back', async () => {
    const a = app()
    await a.settings_set({ key: 'colorTheme', value: 'calm forest at night' })
    await a.settings_set({ key: 'wallOn', value: false })
    expect(appSettings()).toMatchObject({ colorTheme: 'calm forest at night', wallOn: false })
    expect((await a.settings_get()).colorTheme).toBe('calm forest at night')
  })

  test('a value the page cannot take, and a setting only the person changes, are refused', async () => {
    const a = app()
    await expect(a.settings_set({ key: 'colorTheme', value: 'not-a-theme' })).rejects.toThrow(/colorTheme/)
    await expect(a.settings_set({ key: 'yolo', value: true })).rejects.toThrow(/person only/)
    await expect(a.folder_settings_set({ folder: root, settings: { yolo: true } })).rejects.toThrow(/person only/)
  })

  test("a folder's own settings are read and changed without touching the others", async () => {
    const dir = join(root, 'proj')
    mkdirSync(dir)
    const a = app()
    expect(await a.folder_settings_get({ folder: dir })).toBeNull()
    await a.folder_settings_set({ folder: dir, settings: { llmModel: 'm1' } })
    await a.folder_settings_set({ folder: dir, settings: { wallOn: false } })
    expect(await a.folder_settings_get({ folder: dir })).toEqual({ llmModel: 'm1', wallOn: false })
  })

  test('nothing changes without the person or an allow: reading is free', async () => {
    const a = app(false)
    await expect(a.settings_set({ key: 'dim', value: 0.5 })).rejects.toThrow(/needs approval/)
    removeAllRuns() // the chats other test files' routine runs left in the shared folder
    expect(await a.chats_list()).toEqual([])
  })
})

describe('zod.app shortcuts', () => {
  test('Zod adds, changes and removes a keyboard shortcut, and the file is what the window reads', async () => {
    const a = app()
    expect(await a.shortcuts_list()).toEqual([])
    await a.shortcuts_save({
      id: 'brief',
      keys: 'ctrl+shift+m',
      label: 'Briefing',
      action: { type: 'prompt', text: 'Brief me' },
    })
    await a.shortcuts_save({
      id: 'brief',
      keys: 'Ctrl Shift M',
      label: 'Morning briefing',
      action: { type: 'open', page: 'Routines' },
    })
    const list = await a.shortcuts_list()
    expect(list).toEqual([
      { id: 'brief', keys: 'Ctrl Shift M', label: 'Morning briefing', action: { type: 'open', page: 'Routines' } },
    ])
    const { read } = await import('../../src/server/core/workspace.js')
    expect(JSON.parse(read('shortcuts.json')).shortcuts).toHaveLength(1)
    await expect(
      a.shortcuts_save({ id: 'x', keys: 'Ctrl K', label: 'x', action: { type: 'open', page: 'Home' } }),
    ).rejects.toThrow(/already used/)
    await a.shortcuts_remove({ id: 'brief' })
    expect(await a.shortcuts_list()).toEqual([])
  })

  test('without the person or an allow nothing is written', async () => {
    await expect(
      app(false).shortcuts_save({ id: 'x', keys: 'Ctrl Alt J', label: 'x', action: { type: 'open', page: 'Home' } }),
    ).rejects.toThrow(/needs approval/)
  })
})

describe('zod.app browser', () => {
  test('Zod can see whether the extension is linked, and setting it up is a change the person is asked about', async () => {
    const st = await app().browser_status()
    expect(st).toMatchObject({ enabled: expect.any(Boolean), connected: false })
    expect(typeof st.extensionFolder).toBe('string')
    await expect(app(false).browser_setup()).rejects.toThrow(/needs approval/)
  })
})
