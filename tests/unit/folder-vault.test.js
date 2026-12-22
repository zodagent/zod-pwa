import { afterAll, beforeAll, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// a folder is its own vault: the agent's change lands in <folder>/.zod/settings.json and the main settings stay as they were
const was = { ZOD_DATA_DIR: process.env.ZOD_DATA_DIR, ZOD_CONFIG_DIR: process.env.ZOD_CONFIG_DIR }
let base
let work
let F
let S
let T
beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'zod-vault-'))
  process.env.ZOD_DATA_DIR = join(base, 'data')
  process.env.ZOD_CONFIG_DIR = join(base, 'config')
  work = join(base, 'project')
  mkdirSync(work, { recursive: true })
  S = await import('../../src/server/core/settings.js')
  F = await import('../../src/server/core/folder-settings.js')
  T = await import('../../src/server/agent/zod-tools.js')
})
afterAll(() => {
  for (const [k, v] of Object.entries(was)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  rmSync(base, { recursive: true, force: true })
})

test('a change made in a folder makes that folder a vault, started from the main settings, and tells the windows', () => {
  S.saveSettings({ appearance: 'light', colorTheme: 'default' })
  expect(F.isVaultFolder(work)).toBe(true)
  expect(F.isVaultFolder(join(base, 'nope'))).toBe(false)
  expect(F.readFolderSettings(work)).toBeNull()
  const heard = []
  const off = F.onFolderSettings((c) => heard.push(c))
  expect(F.setFolderSetting(work, 'colorTheme', 'calm forest at night')).toMatchObject({ now: 'calm forest at night' })
  off()
  expect(existsSync(join(work, '.zod', 'settings.json'))).toBe(true)
  const mine = JSON.parse(readFileSync(join(work, '.zod', 'settings.json'), 'utf8'))
  expect(mine).toMatchObject({ colorTheme: 'calm forest at night', appearance: 'light' }) // a copy of the main, with the change
  expect(S.appSettings()).toMatchObject({ colorTheme: 'default' }) // the main ones are untouched
  expect(heard).toHaveLength(1)
  expect(heard[0]).toMatchObject({ folder: work, settings: { colorTheme: 'calm forest at night' } })
})

test('the agent works in the open folder: zod_set writes its vault, zod_setting reads it, and no folder means the main settings', async () => {
  S.saveSettings({ appearance: 'light', colorTheme: 'default', workFolder: work })
  expect(T.setSetting('appearance', 'dark')).toMatchObject({ ok: true, now: 'dark', in: 'this folder' })
  expect(JSON.parse(readFileSync(join(work, '.zod', 'settings.json'), 'utf8')).appearance).toBe('dark')
  expect(S.appSettings().appearance).toBe('light') // main
  const tool = T.zodTools().find((t) => t.name === 'zod_setting')
  const out = JSON.parse((await tool.execute({ setting: 'appearance' })).output[0].text)
  expect(out.value).toBe('dark')
  // a setting that is the person's alone is refused in a folder too
  expect(T.setSetting('yolo', 'on').error).toMatch(/person/)
})
