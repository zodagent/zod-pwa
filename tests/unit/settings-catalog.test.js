// The settings catalog (SETTINGS.md) is the list an agent reads to change a setting: it must cover every setting the Settings page offers, and the
// themes it names must be the real ones.
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { SETTINGS, settingsMarkdown } from '../../src/shared/settings-catalog.js'
import { THEME_SENTENCES } from '../../src/shared/theme-sentences.js'

const page = readFileSync('src/client/three/canvas/settingsSchema.js', 'utf8')
const keys = new Set(SETTINGS.map((s) => s.key))

test('every setting the Settings page changes is in the catalog, under the name settings.json uses', () => {
  const fromPage = new Set()
  for (const m of page.matchAll(/\bS\.(\w+)/g)) fromPage.add(m[1])
  for (const m of page.matchAll(/set_\('(\w+)'\)/g)) fromPage.add(m[1])
  for (const m of page.matchAll(/\btg\(\s*'[^']*',\s*'[^']*',\s*'(\w+)'\s*\)/g)) fromPage.add(m[1])
  const SAVED_AS = { theme: 'appearance', cTheme: 'colorTheme' }
  // what is not a stored setting: a button's own state, the key, a profile detail or another page's data
  const NOT_SETTINGS = new Set([
    'clr',
    'customTheme', // the theme Zod made in a chat: kept in the browser
    'wallUrl',
    'pfName',
    'pfEmail',
    'pfTz',
    'pfLang',
    'pfTitle',
    'pfColor',
    'wallUploads',
    'workFolder',
    'dictModel',
  ])
  const missing = [...fromPage].map((k) => SAVED_AS[k] || k).filter((k) => !keys.has(k) && !NOT_SETTINGS.has(k))
  expect(missing).toEqual([])
})

test('the colour themes it lists are the app’s own, and a person-only setting says so', () => {
  const names = THEME_SENTENCES // the built-in themes are sentences, and the app makes its palettes from them
  expect(SETTINGS.find((s) => s.key === 'colorTheme').values).toEqual(['default', ...names])
  const md = settingsMarkdown()
  expect(md).toContain('`yolo`')
  expect(md).toMatch(/`yolo`[^\n]*Only the person changes this one/)
  expect(md).not.toMatch(/llmApiKey/)
})
