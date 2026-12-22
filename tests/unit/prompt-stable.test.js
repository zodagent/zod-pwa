// A provider caches the start of the prompt: it must be the same text from one step to the next, and stay small.
import { afterAll, expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runRules } from '../../src/server/agent/prompt-rules.js'

const was = { ZOD_DATA_DIR: process.env.ZOD_DATA_DIR }
process.env.ZOD_DATA_DIR = join(mkdtempSync(join(tmpdir(), 'zod-prompt-')), 'data')
const { startParts } = await import('../../src/server/hub/host.js')
const { PREAMBLE } = await import('../../src/server/agent/agent-parts.js')

test('the instructions are identical across steps (so they can be cached) and stay under 1,500 tokens', async () => {
  await startParts()
  const a = PREAMBLE()
  expect(PREAMBLE()).toBe(a)
  expect(a.length / 4).toBeLessThan(1500)
  expect(a).toMatch(/working folder/i)
  expect(a).not.toContain('Rules:') // facts about this moment, no rules about how to behave: the model has PROMPT and the object
})

test('source restrictions are explicit and the grant is stated', () => {
  const rules = runRules({ source: 'remote', attended: false, readOnly: true, tools: ['records_find'] })
  expect(rules).toContain('unattended')
  expect(rules).toContain('read-only')
  expect(rules).toContain('Only the tools granted to this run may be used')
  expect(runRules({ source: 'ui', attended: true, readOnly: false, tools: null })).toBe('')
})

afterAll(() => {
  for (const [k, v] of [['ZOD_DATA_DIR', was.ZOD_DATA_DIR]]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
