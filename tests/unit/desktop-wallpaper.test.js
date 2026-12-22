import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { wallpaperFile } from '../../src/server/desktop/desktop-wallpaper.js'

const root = mkdtempSync(join(tmpdir(), 'zod-deskwall-'))
const cacheDir = join(root, 'cache'),
  bundledDir = join(root, 'bundled')
mkdirSync(cacheDir)
mkdirSync(bundledDir)
writeFileSync(join(cacheDir, 'rain.hq.jpg'), 'x')
writeFileSync(join(bundledDir, 'sea.jpg'), 'x')
writeFileSync(join(root, 'secret.jpg'), 'x')
const d = { cacheDir, bundledDir }

test('a cached picture is found from its address, with or without the port', () => {
  expect(wallpaperFile('http://127.0.0.1:8890/zwall/rain.hq.jpg', d)).toBe(join(cacheDir, 'rain.hq.jpg'))
  expect(wallpaperFile('/zwall/rain.hq.jpg', d)).toBe(join(cacheDir, 'rain.hq.jpg'))
})

test('a bundled picture is found', () => {
  expect(wallpaperFile('/zwall-asset/sea.jpg', d)).toBe(join(bundledDir, 'sea.jpg'))
  expect(wallpaperFile('./wallpapers/sea.jpg', d)).toBe(join(bundledDir, 'sea.jpg'))
})

test('nothing outside the wallpaper folders, nothing that is not a picture, nothing missing', () => {
  expect(wallpaperFile('/zwall/..%2Fsecret.jpg', d)).toBeNull()
  expect(wallpaperFile('/zwall-asset/../secret.jpg', d)).toBeNull()
  expect(wallpaperFile('/zwall/missing.jpg', d)).toBeNull()
  expect(wallpaperFile('/zwall/rain.txt', d)).toBeNull()
  expect(wallpaperFile('data:image/png;base64,AAAA', d)).toBeNull()
  expect(wallpaperFile('', d)).toBeNull()
})
