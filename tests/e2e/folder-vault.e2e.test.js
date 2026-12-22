// A folder is its own vault: opening it makes <folder>/.zod/settings.json, a change the agent makes there shows in the window, a change to the
// main settings does not overwrite it, and leaving the folder brings the main settings back. Real Chrome, throwaway server of its own.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const PORT = 19880 + Math.floor(Math.random() * 15)
const BASE = `http://127.0.0.1:${PORT}`
let dir, server, browser

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'zod-e2e-vault-'))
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
}, 90_000)

afterAll(async () => {
  await browser?.close()
  server?.kill()
  rmSync(dir, { recursive: true, force: true })
})

test('a folder keeps its own look: its vault is made on first open, the agent’s change shows, the main settings do not overwrite it', async () => {
  const folder = join(dir, 'project')
  mkdirSync(folder, { recursive: true })
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } })
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.openFolder, null, { timeout: 30_000 })
  await page.waitForTimeout(3000)
  const look = () =>
    page.evaluate(() => ({ theme: window.zod.st.settings.theme, cTheme: window.zod.st.settings.cTheme }))

  // the main settings: dark
  await fetch(`${BASE}/api/state`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ settings: { appearance: 'dark' } }),
  })
  await page.waitForFunction(() => window.zod.st.settings.theme === 'dark', null, { timeout: 10_000 })

  // opening the folder makes its vault, started from the main settings
  await page.evaluate((f) => window.zod.openFolder(f), folder)
  const file = join(folder, '.zod', 'settings.json')
  for (let i = 0; i < 40 && !existsSync(file); i++) await page.waitForTimeout(250)
  expect(existsSync(file)).toBe(true)
  expect(JSON.parse(readFileSync(file, 'utf8')).appearance).toBe('dark')

  // the agent changed this folder's settings (the server pushes it): the window shows them, with this folder's own custom theme
  const custom = {
    mode: 'light',
    b1: '#f4efe6',
    b2: '#ebe4d6',
    b3: '#ddd3c0',
    content: '#1b1a18',
    primary: '#b07d12',
    secondary: '#7a5a1f',
    accent: '#c2410c',
  }
  expect(await page.evaluate(() => window.zod.st.settings.customTheme ?? null)).toBeNull() // none yet
  const took = await page.evaluate((c) => window.zod.folderPatch(c), {
    folder,
    settings: { appearance: 'light', colorTheme: 'custom', customTheme: custom },
  })
  expect(took).toBe(true)
  expect(await look()).toEqual({ theme: 'light', cTheme: 'custom' })
  expect(await page.evaluate(() => window.zod.st.settings.customTheme?.primary)).toBe('#b07d12')

  // a change to the MAIN settings while the folder is open is kept for later, not laid over the folder's
  await fetch(`${BASE}/api/state`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ settings: { appearance: 'dark', bgBlur: 7 } }),
  })
  await page.waitForTimeout(1500)
  expect((await look()).theme).toBe('light') // the folder keeps its own

  // a patch for another folder is not this window's
  expect(
    await page.evaluate(() => window.zod.folderPatch({ folder: '/somewhere/else', settings: { appearance: 'dark' } })),
  ).toBe(false)

  // leaving the folder brings the main settings back (with the change made to them meanwhile)
  await page.evaluate(() => window.zod.leaveFolder())
  await page.waitForTimeout(600)
  expect((await look()).theme).toBe('dark')
  expect(await page.evaluate(() => window.zod.st.settings.customTheme ?? null)).toBeNull() // the folder's custom theme does not follow
  await page.close()
}, 120_000)
