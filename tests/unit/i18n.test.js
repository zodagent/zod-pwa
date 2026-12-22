import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let dir
const old = process.env.ZOD_DATA_DIR
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'zod-i18n-'))
  process.env.ZOD_DATA_DIR = dir
})
afterAll(() => {
  if (old === undefined) delete process.env.ZOD_DATA_DIR
  else process.env.ZOD_DATA_DIR = old
  rmSync(dir, { recursive: true, force: true })
})

const post = (body) => new Request('http://x/api/i18n', { method: 'POST', body: JSON.stringify(body) })

test('the model answer is read, and only short plain translations of the asked labels are kept', async () => {
  const { accept, parseDict } = await import('../../src/server/agent/i18n.js')
  expect(parseDict('Sure!\n```json\n{"New":"جديد"}\n```')).toEqual({ New: 'جديد' })
  expect(parseDict('no json')).toEqual({})
  const got = accept(['New', 'Search', 'Settings'], {
    New: 'جديد',
    Search: 'x'.repeat(500),
    Settings: 'a\nb',
    Other: 'غير مطلوب',
  })
  expect(got).toEqual({ New: 'جديد' })
})

test('missing labels are translated once, kept in a file, and not asked again', async () => {
  const { i18nAnswer } = await import('../../src/server/agent/i18n.js')
  const asked = []
  const fake = async (prompt) => {
    asked.push(prompt)
    return '{"New":"جديد","Search":"بحث"}'
  }
  const r1 = await i18nAnswer(post({ lang: 'ar', name: 'Arabic', strings: ['New', 'Search'] }), {}, fake)
  expect(r1).toEqual({ ok: true, lang: 'ar', dict: { New: 'جديد', Search: 'بحث' } })
  const r2 = await i18nAnswer(post({ lang: 'ar', name: 'Arabic', strings: ['New', 'Search'] }), {}, fake)
  expect(r2.dict).toEqual({})
  expect(asked.length).toBe(1) // the second time nothing was asked
  const got = await i18nAnswer(new Request('http://x/api/i18n?lang=ar'), {}, fake)
  expect(got.dict).toEqual({ New: 'جديد', Search: 'بحث' })
  expect(JSON.parse(readFileSync(join(dir, 'state', 'i18n', 'ar.json'), 'utf8'))).toEqual(got.dict)
})

test('a bad language, no labels, and a model that fails are answered plainly', async () => {
  const { i18nAnswer } = await import('../../src/server/agent/i18n.js')
  expect((await i18nAnswer(post({ lang: '../x', name: 'X', strings: ['a'] }), {}, async () => '{}')).ok).toBe(false)
  expect((await i18nAnswer(post({ lang: 'fr', name: 'French', strings: [] }), {}, async () => '{}')).dict).toEqual({})
  const r = await i18nAnswer(post({ lang: 'fr', name: 'French', strings: ['Hello'] }), {}, async () => {
    throw new Error('no model is linked')
  })
  expect(r).toEqual({ ok: false, reason: 'no model is linked' })
})
