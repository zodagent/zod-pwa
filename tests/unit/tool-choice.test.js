// The model-free half of the tool-choice evaluation (tests/bench/decision/tools.mjs asks a real model; this never does). For each plain phrasing a
// person uses: the capability it should lead to exists, and a ranking by words over what the capabilities say about themselves puts it in the top
// three, so a summary that does not use the person's words fails here, before a model has to guess.
import { beforeAll, expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PHRASINGS } from '../bench/decision/phrasings.js'
import { rank } from '../bench/decision/rank.js'

let caps
beforeAll(async () => {
  process.env.ZOD_DATA_DIR = join(mkdtempSync(join(tmpdir(), 'zod-choice-')), 'data')
  const { registry } = await import('../../src/server/capability/bridge.js')
  const { ensureCapabilities } = await import('../../src/server/schedules/capabilities.js')
  await ensureCapabilities()
  caps = registry.list().map((c) => ({ id: c.id, summary: c.summary }))
})

test('there are about forty phrasings and each names capabilities that exist', () => {
  expect(PHRASINGS.length).toBeGreaterThanOrEqual(40)
  const ids = new Set(caps.map((c) => c.id))
  const missing = PHRASINGS.flatMap((p) => p.expect.filter((id) => !ids.has(id)).map((id) => `${p.say} -> ${id}`))
  expect(missing).toEqual([])
})

test('every phrasing ranks one of its capabilities in the top three by the words of the summaries', () => {
  const lost = []
  for (const p of PHRASINGS) {
    const top = rank(p.say, caps)
      .slice(0, 3)
      .map((r) => r.id)
    if (!p.expect.some((id) => top.includes(id)))
      lost.push(`"${p.say}" wants ${p.expect.join(' or ')}; the words found ${top.join(', ')}`)
  }
  expect(lost).toEqual([])
})

test('every capability summary fits in a line a model reads (under 160 characters)', () => {
  expect(caps.filter((c) => c.summary.length > 160).map((c) => c.id)).toEqual([])
})
