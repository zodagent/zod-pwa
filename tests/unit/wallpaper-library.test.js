import { afterAll, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileNameOf, variantsOf } from '../../src/server/desktop/wallpaper-files.js'
import { createWallpaperLibrary } from '../../src/server/desktop/wallpaper-library.js'

const dir = mkdtempSync(join(tmpdir(), 'zod-wall-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const names = Array.from({ length: 30 }, (_, i) => `main/pic-${i}.png`)
const calls = { tree: 0, preview: 0 }
const fake = async (url) => {
  if (String(url).includes('api.github.com')) {
    calls.tree++
    return Response.json({
      sha: 'abc',
      tree: [...names.map((path) => ({ type: 'blob', path })), { type: 'blob', path: 'readme.md' }],
    })
  }
  calls.preview++
  return new Response(new Uint8Array(500).fill(7))
}

test('the list is kept as a file, in a fixed order, and a page comes from it', async () => {
  const lib = createWallpaperLibrary({ dir, fetchImpl: fake })
  const a = await lib.page(0, 12, 'http://x')
  expect(a).toMatchObject({ ok: true, total: 30, offset: 0 })
  expect(a.items).toHaveLength(12)
  expect(existsSync(join(dir, 'library.json'))).toBe(true)
  const again = createWallpaperLibrary({ dir, fetchImpl: fake })
  const b = await again.page(0, 12, 'http://x')
  expect(b.items.map((i) => i.url)).toEqual(a.items.map((i) => i.url)) // same order after a restart
  expect(calls.tree).toBe(1) // the second one read the file
  const rest = await again.page(12, 100, 'http://x')
  expect(rest.items).toHaveLength(18)
  expect(new Set([...a.items, ...rest.items].map((i) => i.url)).size).toBe(30) // no picture twice, none missing
})

test('every preview is downloaded in the background, and pages then point at the files', async () => {
  const lib = createWallpaperLibrary({ dir, fetchImpl: fake })
  await lib.ensureIndex()
  await lib.fill()
  expect(calls.preview).toBeGreaterThanOrEqual(30 - 0)
  const p = await lib.page(0, 5, 'http://x')
  expect(p.ready).toBe(30)
  for (const it of p.items) expect(it.thumb).toBe(`http://x/zwall/${variantsOf(fileNameOf(it.url)).preview}`) // named like the picture
  const before = calls.preview
  await lib.fill()
  expect(calls.preview).toBe(before) // nothing is downloaded twice
})

test('a service that is down stops the download instead of hammering it', async () => {
  const d2 = mkdtempSync(join(tmpdir(), 'zod-wall2-'))
  let n = 0
  const down = async (url) => {
    if (String(url).includes('api.github.com')) return fake(url)
    n++
    return new Response('no', { status: 503 })
  }
  const lib = createWallpaperLibrary({ dir: d2, fetchImpl: down, concurrency: 2 })
  await lib.ensureIndex()
  await lib.fill()
  expect(n).toBeLessThan(30)
  rmSync(d2, { recursive: true, force: true })
})

test('when the full list is refused, a sample from the picture service keeps the panel working and is tried again soon', async () => {
  const d3 = mkdtempSync(join(tmpdir(), 'zod-wall3-'))
  let n = 0
  const refused = async (url) => {
    if (String(url).includes('api.github.com')) return new Response('rate limited', { status: 403 })
    n++
    return Response.json({
      wallpapers: Array.from({ length: 10 }, (_, i) => `https://img.example/p${(n * 3 + i) % 40}.png`),
    })
  }
  const lib = createWallpaperLibrary({ dir: d3, fetchImpl: refused })
  const p = await lib.page(0, 50, 'http://x')
  expect(p.ok).toBe(true)
  expect(p.total).toBeGreaterThan(10)
  expect(JSON.parse(readFileSync(join(d3, 'library.json'), 'utf8')).partial).toBe(true)
  rmSync(d3, { recursive: true, force: true })
})

test('offset -1 lists only the pictures downloaded in full (the sharp copy), never the small previews', async () => {
  const d = mkdtempSync(join(tmpdir(), 'zod-wall-dl-'))
  try {
    const { writeFileSync } = await import('node:fs')
    for (const f of [
      'a-sea.png.hq.jpg',
      'b-hill.png.hq.jpg',
      'c-only-preview.png.preview.webp',
      'd-thumb.png.thumb.jpg',
      'e-original.png',
    ])
      writeFileSync(join(d, f), 'x')
    const lib = createWallpaperLibrary({ dir: d, fetchImpl: fake })
    const r = await lib.page(-1, 1, 'http://x')
    expect(r).toMatchObject({ ok: true, total: 2, ready: 2 })
    expect(r.items.map((i) => i.url)).toEqual(['http://x/zwall/a-sea.png.hq.jpg', 'http://x/zwall/b-hill.png.hq.jpg'])
    expect(
      (await createWallpaperLibrary({ dir: join(d, 'none'), fetchImpl: fake }).page(-1, 1, 'http://x')).total,
    ).toBe(0)
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})
