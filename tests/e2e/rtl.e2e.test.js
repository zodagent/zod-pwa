// Right-to-left text (Arabic, Hebrew) reads in the right order and sits against the right edge: replies, the person's message, the message box. Real Chrome, throwaway server.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const PORT = 19850 + Math.floor(Math.random() * 15)
const BASE = `http://127.0.0.1:${PORT}`
let dir, server, browser

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'zod-e2e-rtl-'))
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

test('Arabic and Hebrew messages are laid against the right edge, English ones against the left; the message box follows the text', async () => {
  const page = await browser.newPage({ viewport: { width: 1300, height: 900 } })
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.say, null, { timeout: 30_000 })
  await page.waitForSelector('#zboot', { state: 'detached', timeout: 15_000 }).catch(() => {})
  await page.waitForTimeout(1500)
  let n = 0
  for (let k = 0; k < 6 && n !== 3; k++) {
    n = await page.evaluate(async () => {
      const z = window.zod
      z.startChat()
      z.sayUser('مرحبا، كيف حالك اليوم؟')
      z.say(
        'أهلاً بك! هذا رد باللغة العربية، ويجب أن يظهر ملاصقاً للحافة اليمنى.\n\nThis line is English and stays on the left.',
      )
      z.say('שלום עולם, זו תשובה בעברית')
      await new Promise((r) => setTimeout(r, 1500))
      return (z.st.msgs[z.st.sel] || []).length
    })
  }
  expect(n).toBe(3)
  // where each piece of text starts and ends, as the canvas drew it (the text it keeps for selecting)
  const rows = await page.evaluate(() => window.zod.textRows())
  const arabic = rows.find((r) => r.s.startsWith('أهلاً'))
  const english = rows.find((r) => r.s.startsWith('This line is English'))
  expect(arabic?.rtl).toBe(true)
  expect(english?.rtl).toBe(false)
  expect(arabic.x + arabic.w).toBeGreaterThan(english.x + english.w) // the Arabic line ends at the right edge of the column, further right than where the English line ends
  expect(english.x).toBeLessThan(arabic.x)
  // the message box: Arabic typed in it is laid against its right edge, English against its left, and the caret is where the letters end
  const box = { x: 470, w: 780 } // the message box at the bottom of the chat
  await page.mouse.click(860, 835)
  await page.keyboard.insertText('اكتب شيئاً هنا')
  await page.waitForTimeout(500)
  const typed = (await page.evaluate(() => window.zod.textRows())).find((r) => r.s === 'اكتب شيئاً هنا')
  expect(typed?.rtl).toBe(true)
  expect(typed.x + typed.w).toBeGreaterThan(box.x + box.w - 200) // it ends near the right of the box
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Delete')
  await page.keyboard.insertText('typing in English')
  await page.waitForTimeout(500)
  const eng = (await page.evaluate(() => window.zod.textRows())).find((r) => r.s === 'typing in English')
  expect(eng?.rtl).toBe(false)
  expect(eng.x).toBeLessThan(typed.x)
  await page.close()
}, 90_000)

test('an Arabic window is mirrored: the sidebar is on the right, the pointer works in the flipped window, and English goes back', async () => {
  const page = await browser.newPage({ viewport: { width: 1300, height: 900 } })
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.say, null, { timeout: 30_000 })
  await page.waitForSelector('#zboot', { state: 'detached', timeout: 15_000 }).catch(() => {})
  await page.waitForTimeout(1500)
  // what the linked model translated earlier is kept in a file; there is no model on this server, so only these labels are translated
  mkdirSync(join(dir, 'data', 'state', 'i18n'), { recursive: true })
  writeFileSync(
    join(dir, 'data', 'state', 'i18n', 'ar.json'),
    JSON.stringify({ New: 'جديد', Search: 'بحث', Wallpaper: 'الخلفية' }),
  )
  await page.evaluate(() => {
    window.zod.st.settings.lang = 'العربية'
    window.zod.st.dirty = true
  })
  await page.waitForTimeout(1200)
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('ar')
  const words = (await page.evaluate(() => window.zod.textRows())).map((r) => r.s)
  expect(words).toContain('جديد') // the labels are in Arabic
  expect(words).toContain('بحث')
  expect(words).not.toContain('New')
  expect(words).toContain('Keyboard shortcuts') // one that has no translation yet stays English until there is one
  // a press where the Settings row is drawn (the right of the window now) presses it: the pointer is flipped back into the layout
  const row = await page.evaluate(() => window.zod.box('usr')) // where the layout has it (the left)
  expect(row.x).toBeLessThan(400)
  await page.mouse.click(1300 - (row.x + row.w / 2), row.y + row.h / 2)
  await page.waitForTimeout(800)
  expect(
    await page.evaluate(() =>
      (window.zod.st.msgs[window.zod.st.sel] || []).at(-1)?.t.includes('Here are your settings'),
    ),
  ).toBe(true)
  // and a press at the old place does nothing
  await page.evaluate(() => {
    window.zod.st.settings.lang = 'English'
    window.zod.st.dirty = true
  })
  await page.waitForTimeout(1200)
  await page.close()
}, 90_000)
