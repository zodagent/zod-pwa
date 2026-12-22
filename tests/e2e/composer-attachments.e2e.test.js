// A file or picture attached in the composer shows in both composers: the chat box and the Home screen box: a thumbnail or name chip, and a cross to take it off.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { chromium } from 'playwright'

const PORT = 19600 + Math.floor(Math.random() * 300)
const BASE = `http://127.0.0.1:${PORT}`
let dir, server, browser

// a small solid-colour PNG, written here so the test needs no image library
function png(w, h, [r, g, b]) {
  const crcT = []
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crcT[n] = c >>> 0
  }
  const crc = (buf) => {
    let c = 0xffffffff
    for (const x of buf) c = crcT[(c ^ x) & 255] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type), data])
    const c = Buffer.alloc(4)
    c.writeUInt32BE(crc(td))
    return Buffer.concat([len, td, c])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const row = Buffer.alloc(1 + w * 3)
  for (let x = 0; x < w; x++) {
    row[1 + x * 3] = r
    row[2 + x * 3] = g
    row[3 + x * 3] = b
  }
  const raw = Buffer.concat(Array.from({ length: h }, () => row))
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'zod-e2e-att-'))
  server = Bun.spawn(['bun', 'run', 'src/server/browser-server.js'], {
    env: {
      ...process.env,
      HOME: join(dir, 'home'),
      ZOD_DATA_DIR: join(dir, 'data'),
      ZOD_AGENT_DB: join(dir, 'agent'),
      ZOD_HUB_PORT: String(PORT),
    },
    stdout: 'pipe',
    stderr: 'pipe',
  })
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${BASE}/`)).ok) break
    } catch {}
    await Bun.sleep(500)
  }
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    channel: process.env.CHROME_PATH ? undefined : 'chrome',
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
    ],
  })
}, 60_000)

afterAll(async () => {
  await browser?.close()
  server?.kill()
  rmSync(dir, { recursive: true, force: true })
})

test('an attached picture and file show above the chat composer, with a cross on each', async () => {
  const photo = join(dir, 'photo.png')
  const note = join(dir, 'note.txt')
  writeFileSync(photo, png(320, 200, [31, 111, 139]))
  writeFileSync(note, 'a note')
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 160)))
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.startChat, null, { timeout: 30_000 })
  await page.waitForTimeout(3500)
  const ids = () => page.evaluate(() => window.zod.ids())
  const att = () => page.evaluate(() => window.zod['st'].att.map((a) => a[0]))

  // the chat's composer: the paperclip opens the browser's file chooser; pick the picture and the text file
  await page.evaluate(() => window.zod.startChat())
  await page.waitForTimeout(800)
  const [fc] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 15_000 }),
    page.evaluate(() => window.zod.click('plus')),
  ])
  await fc.setFiles([photo, note])
  await page.waitForTimeout(1500)
  expect(await att()).toEqual(['photo.png', 'note.txt'])
  expect(await ids()).toContain('ath0') // the picture's thumbnail
  expect(await ids()).toContain('rm0')
  expect(await ids()).toContain('rm1')

  // another picture can be attached from the same composer
  const [fc2] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 15_000 }),
    page.evaluate(() => window.zod.click('plus')),
  ])
  await fc2.setFiles([photo])
  await page.waitForTimeout(1500)
  expect(await att()).toEqual(['photo.png', 'note.txt', 'photo.png'])
  let id = await ids()
  expect(id.filter((x) => /^ath\d+$/.test(x)).length).toBe(2) // both pictures have a thumbnail
  expect(id.filter((x) => /^rm\d+$/.test(x)).length).toBe(3) // and a cross

  // the cross takes the file off the list
  await page.evaluate(() => window.zod.click('rm1'))
  await page.waitForTimeout(400)
  expect(await att()).toEqual(['photo.png', 'photo.png'])
  id = await ids()
  expect(id.filter((x) => /^rm\d+$/.test(x)).length).toBe(2) // the chip is gone, the two pictures keep a cross each

  // files attached with no words typed are still sent: the new message holds the pictures
  const sent = await page.evaluate(() => {
    const z = window.zod
    z.send('')
    const m = (z.st.msgs[z.st.sel] || []).find((x) => x.r === 'u') || {}
    return { att: z.st.att.length, files: m.files || [] }
  })
  expect(sent.att).toBe(0)
  expect(sent.files).toEqual(['photo.png', 'photo.png'])
  expect(errors).toEqual([])
}, 120_000)
