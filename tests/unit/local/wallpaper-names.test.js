import { afterAll, expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { backfill, learn, nameFromUrl, shaOf, wallpaperName } from '../../../src/server/desktop/wallpaper-names.js'

const was = { ZOD_WALLNAMES_FILE: process.env.ZOD_WALLNAMES_FILE }

test('a wallpaper is named after its file, not its number', () => {
  expect(nameFromUrl('https://raw.githubusercontent.com/x/storage/main/main/knight-reading-in-rain-01.png')).toBe(
    'Knight reading in rain 01',
  )
  expect(nameFromUrl('https://x.io/a/glowing_cubes-s.png?v=2')).toBe('Glowing cubes s')
  expect(wallpaperName({ id: 'default.jpg' })).toBe('Default')
  expect(wallpaperName({ id: '' })).toBe('None')
  // a picture kept under its own name says what it is called, whichever of its files is asked about
  expect(wallpaperName({ id: 'http://127.0.0.1:8790/zwall/knight-reading-in-rain-01.png' })).toBe(
    'Knight reading in rain 01',
  )
  expect(wallpaperName({ id: 'http://127.0.0.1:8790/zwall/knight-reading-in-rain-01.png.hq.jpg' })).toBe(
    'Knight reading in rain 01',
  )
  expect(wallpaperName({ id: 'http://127.0.0.1:8790/zwall/abc.png', name: 'Own name' })).toBe('Own name')
})

test('a cached copy (named by a hash) gets its name back from what was remembered or listed', async () => {
  process.env.ZOD_WALLNAMES_FILE = join(mkdtempSync(join(tmpdir(), 'wn-')), 'names.json')
  const url = 'https://raw.githubusercontent.com/x/storage/main/main/girl-ship-alien.png'
  const cached = {
    id: `http://127.0.0.1:8790/zwall/${shaOf(url)}.png`,
    thumb: `http://127.0.0.1:8790/zwall/thumb_${shaOf(url)}.jpg`,
  }
  expect(wallpaperName(cached)).toBe('')
  learn(url)
  expect(wallpaperName(cached)).toBe('Girl ship alien')
  process.env.ZOD_WALLNAMES_FILE = join(mkdtempSync(join(tmpdir(), 'wn-')), 'names.json')
  await backfill(async () => ({ json: async () => ({ wallpapers: [url] }) }))
  expect(wallpaperName(cached)).toBe('Girl ship alien')
})

afterAll(() => {
  for (const [k, v] of [['ZOD_WALLNAMES_FILE', was.ZOD_WALLNAMES_FILE]]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
