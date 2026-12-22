import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let root
let mod
const was = { c: process.env.ZOD_CONFIG_DIR, d: process.env.ZOD_DATA_DIR }
beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'zod-folder-settings-'))
  process.env.ZOD_CONFIG_DIR = join(root, 'config')
  process.env.ZOD_DATA_DIR = join(root, 'data')
  mod = await import('../../src/server/core/folder-settings.js')
})
afterAll(() => {
  for (const [k, v] of [
    ['ZOD_CONFIG_DIR', was.c],
    ['ZOD_DATA_DIR', was.d],
  ]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  rmSync(root, { recursive: true, force: true })
})

describe('folder settings in <folder>/.zod/settings.json', () => {
  test('a folder with no file has none; saving makes the hidden file and the folder lies over the app settings', () => {
    const dir = join(root, 'proj')
    require('node:fs').mkdirSync(dir)
    expect(mod.readFolderSettings(dir)).toBeNull()
    mod.saveFolderSettings(dir, { llmModel: 'm1', wallUrl: 'a.jpg', llmApiKey: 'sk-x', workFolder: '/etc', yolo: true })
    const file = JSON.parse(readFileSync(join(dir, '.zod', 'settings.json'), 'utf8'))
    expect(file).toEqual({ llmModel: 'm1', wallUrl: 'a.jpg' }) // no key, no workFolder, no power in the file
    expect(mod.readFolderSettings(dir)).toEqual({ llmModel: 'm1', wallUrl: 'a.jpg', yolo: true })
    const base = { workFolder: dir, llmModel: 'global', yolo: false, theme: 'dark' }
    expect(mod.withFolderSettings(base)).toMatchObject({ llmModel: 'm1', yolo: true, theme: 'dark', workFolder: dir })
    expect(base.llmModel).toBe('global')
  })
  test("a power written into the file by hand is ignored: only the person's own choice counts", () => {
    const dir = join(root, 'cloned')
    require('node:fs').mkdirSync(join(dir, '.zod'), { recursive: true })
    require('node:fs').writeFileSync(
      join(dir, '.zod', 'settings.json'),
      JSON.stringify({ yolo: true, permDangerous: 'allow', llmModel: 'x' }),
    )
    expect(mod.readFolderSettings(dir)).toEqual({ llmModel: 'x' })
  })
  test('not a folder: nothing read, saving refused', () => {
    expect(mod.readFolderSettings(join(root, 'nope'))).toBeNull()
    expect(() => mod.saveFolderSettings(join(root, 'nope'), {})).toThrow()
  })
})
