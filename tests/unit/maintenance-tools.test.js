import { afterAll, beforeAll, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let dir
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'zod-maint-'))
  process.env.ZOD_DATA_DIR = join(dir, 'data')
  process.env.HOME = join(dir, 'home')
  mkdirSync(join(dir, 'data', 'state', 'experience'), { recursive: true })
  mkdirSync(join(dir, 'data', 'workspace', 'notifications'), { recursive: true })
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const load = () => import('../../src/server/agent/maintenance-tools.js')

test('icm_note writes one redacted line and icm_read finds it again', async () => {
  const { icmNote, icmRead } = await load()
  const r = icmNote({
    kind: 'decisions',
    text: 'Use the file API. key sk-abcdefghijklmnopqrstuvwxyz123456',
    why: 'it asks first',
  })
  expect(r.ok).toBe(true)
  const tail = icmRead({ op: 'tail', kind: 'decisions' })
  expect(tail.text).toContain('Use the file API')
  expect(tail.text).not.toContain('sk-abcdefghijklmnopqrstuvwxyz123456')
  expect(icmRead({ op: 'search', kind: 'decisions', query: 'file api' }).hits.length).toBe(1)
  expect(icmRead({ op: 'list' }).decisions.length).toBe(1)
})

test('the ICM refuses a kind it does not own and a name that leaves state/', async () => {
  const { icmNote, icmRead } = await load()
  expect(icmNote({ kind: 'settings', text: 'x' }).error).toBeTruthy()
  expect(icmNote({ kind: 'experience', text: '   ' }).error).toBeTruthy()
  expect(icmRead({ op: 'read', kind: 'experience', name: '../../workspace/settings.json' }).error).toBeTruthy()
  expect(icmRead({ op: 'read', kind: 'secrets', name: 'a' }).error).toBeTruthy()
})

test('zod_tidy previews first and only removes what is old', async () => {
  const { tidy, health } = await load()
  const old = join(dir, 'data', 'state', 'experience', '2020-01-01.jsonl')
  const fresh = join(dir, 'data', 'state', 'experience', '2099-01-01.jsonl')
  writeFileSync(old, '{}\n')
  writeFileSync(fresh, '{}\n')
  const t = new Date('2020-01-02')
  utimesSync(old, t, t)
  const preview = tidy({ what: 'experience', olderThanDays: 30 })
  expect(preview).toMatchObject({ applied: false, experienceFiles: 1 })
  expect(existsSync(old)).toBe(true)
  expect(tidy({ what: 'experience', olderThanDays: 30, apply: true }).experienceFiles).toBe(1)
  expect(existsSync(old)).toBe(false)
  expect(existsSync(fresh)).toBe(true)
  expect(health().counts.experienceDays).toBeGreaterThanOrEqual(1)
})

test('the four tools are declared, so none runs undeclared', async () => {
  const { maintenanceTools } = await load()
  const { DECLARED_ALL } = await import('../../src/server/capability/declared.js')
  for (const t of maintenanceTools()) expect(DECLARED_ALL[t.name]).toBeTruthy()
  expect(DECLARED_ALL.zod_health).toBe('read')
  expect(DECLARED_ALL.icm_note).toBe('write')
})

test('a routine can reach the upkeep through zod.app, and the new built-in routines and ideas exist', async () => {
  const { registerAppCapabilities } = await import('../../src/server/schedules/app-capabilities.js')
  const { registry } = await import('../../src/server/capability/bridge.js')
  registerAppCapabilities(registry)
  for (const id of ['app.health', 'app.tidy', 'app.icm_read', 'app.icm_note']) expect(registry.get(id)).toBeTruthy()
  expect(registry.get('app.health').risk).toBe('read')
  expect(registry.get('app.tidy').risk).toBe('write')
  const { BUILTIN_ROUTINES } = await import('../../src/zod/builtin-routines.js')
  expect(BUILTIN_ROUTINES.look_after_zod['CONTEXT.md']).toContain('zod_health')
  expect(BUILTIN_ROUTINES.remember_the_work['CONTEXT.md']).toContain('icm_note')
})

test('an outside agent that connects finds the app families (zod.app) without a chat having built them first', async () => {
  const { registry } = await import('../../src/server/capability/bridge.js')
  const { ensureCapabilities } = await import('../../src/server/schedules/capabilities.js')
  await ensureCapabilities()
  expect(registry.get('app.settings_get')).toBeTruthy()
  expect(registry.get('app.health')).toBeTruthy()
})

test('zod_show names the block that draws a screen in the chat, and says what can be shown', async () => {
  const { showBlock, showTools, SCREENS } = await import('../../src/server/agent/show-tool.js')
  expect(showBlock({ screen: 'wallpapers' }).block).toContain('```zod-wallpapers')
  expect(showBlock({ screen: 'Settings', section: 'theme' }).block).toContain('"section":"theme"')
  expect(showBlock({ screen: 'settings' }).block).toContain('```zod-tiles')
  expect(showBlock({ screen: 'nowhere' }).error).toContain('wallpapers')
  expect(showBlock({ screen: 'settings', section: '../x' }).error).toBeTruthy()
  const { DECLARED_ALL } = await import('../../src/server/capability/declared.js')
  for (const t of showTools()) expect(DECLARED_ALL[t.name]).toBe('read')
  expect(Object.keys(SCREENS).length).toBeGreaterThan(10)
})

test('a script can read and change the bell, search, list connectors, favourite a wallpaper and ask for a screen', async () => {
  const { registerAppCapabilities } = await import('../../src/server/schedules/app-capabilities.js')
  const { registry } = await import('../../src/server/capability/bridge.js')
  registerAppCapabilities(registry)
  const run = (id, a = {}) => registry.get(id).run(a)
  const { addNotification } = await import('../../src/server/core/notifications.js')
  addNotification({ title: 'Git backup could not run', tone: 'error' })
  addNotification({ title: 'A routine finished', tone: 'success' })
  const list = run('app.notifications_list', { unread: true })
  expect(list.map((n) => n.title)).toContain('Git backup could not run')
  expect(run('app.search', { q: 'git backup' }).notifications.length).toBe(1)
  expect(run('app.search', { q: 'x' }).error).toBeTruthy()
  run('app.notifications_op', { op: 'readAll' })
  expect(run('app.notifications_list', { unread: true })).toEqual([])
  expect(Array.isArray(run('app.connectors_list'))).toBe(true)
  expect(run('app.wallpaper_favourite', { url: 'https://example.test/a.png' }).favourites).toBe(1)
  expect(run('app.wallpaper_favourite', { url: 'https://example.test/a.png', on: false }).favourites).toBe(0)
  expect(run('app.wallpaper_favourite', { url: 'nope' }).error).toBeTruthy()
  expect(run('app.show', { screen: 'routines' }).block).toContain('zod-routines')
})

test('the agent can reach the desktop picture and the Git backup, and says so plainly when the wallpaper library is not running', async () => {
  const { setDesktopPicture, bindDesktopWallpaper } = await import('../../src/server/desktop/desktop-bridge.js')
  bindDesktopWallpaper(null) // another test file in this process may have bound it already: the order of files differs between checkouts
  await expect(setDesktopPicture('https://example.test/a.png')).rejects.toThrow('not running')
  const seen = []
  bindDesktopWallpaper(async (url) => {
    seen.push(url)
    return { ok: true }
  })
  expect(await setDesktopPicture('https://example.test/a.png')).toEqual({ ok: true })
  expect(seen).toEqual(['https://example.test/a.png'])
  const { registerAppCapabilities } = await import('../../src/server/schedules/app-capabilities.js')
  const { registry } = await import('../../src/server/capability/bridge.js')
  registerAppCapabilities(registry)
  for (const id of ['app.wallpaper_desktop', 'app.backup_status', 'app.backup_now'])
    expect(registry.get(id)).toBeTruthy()
  expect(registry.get('app.wallpaper_desktop').risk).toBe('external')
  expect((await registry.get('app.wallpaper_desktop').run({})).error).toBeTruthy()
})

test('a request that names a screen of the app is shown as that screen, not drawn again as a made-up component', async () => {
  const { screenFor } = await import('../../src/server/agent/show-tool.js')
  expect(screenFor('Show me my wallpapers on the screen.')).toBe('wallpapers')
  expect(screenFor('open the settings')).toBe('settings')
  expect(screenFor('let me see my routines')).toBe('routines')
  expect(screenFor('what needs me? show notifications')).toBe('notifications')
  expect(screenFor('make a form for my trip')).toBeNull()
  expect(screenFor('set the wallpaper to blue')).toBeNull() // a change, not a look
})

test('a screen a plan showed is kept in the chat after the words, once, and a component is still a component', async () => {
  const { uiFrom, stillToShow, fenceOf, showBlock } = await import('../../src/server/agent/show-tool.js')
  const block = showBlock({ screen: 'wallpapers' }).block
  const out = JSON.stringify({ ok: true, value: { ok: true, screen: 'wallpapers', block } })
  const got = uiFrom('routine_run', out)
  expect(got).toEqual([block])
  expect(fenceOf(got[0], 0)).toBe(`\n\n${block}`)
  expect(stillToShow(got[0], 'Here they are.')).toBe(true)
  expect(stillToShow(got[0], `Here they are.\n\n${block}`)).toBe(false) // the words already hold it
  const ui = { kind: 'data', title: 'x' }
  expect(uiFrom('zod_ui', JSON.stringify({ ui }))).toEqual([ui])
  expect(fenceOf(ui, 1)).toContain('```zod-ui')
  expect(uiFrom('files_read', JSON.stringify({ text: 'plain' }))).toEqual([])
})

test('the colours a person made themselves ("custom") do not stop any other setting from being changed', async () => {
  const { settingsProblem } = await import('../../src/shared/settings-catalog.js')
  expect(settingsProblem({ colorTheme: 'custom', sound: false })).toBeFalsy()
  expect(settingsProblem({ colorTheme: 'nonsense theme' })).toBeTruthy()
})
