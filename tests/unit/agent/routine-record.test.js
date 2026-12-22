import { expect, test } from 'bun:test'
import { labelOf, reviseContext, trackOf } from '../../../src/server/agent/routine-record.js'

const ok = { status: 'ok', result: 'done' }
const bad = (e) => ({ status: 'error', error: e })

test('the record counts what worked and what failed, and how many failures in a row the newest runs have', () => {
  expect(trackOf([])).toMatchObject({ runs: 0, ok: 0, failed: 0, failing: 0 })
  expect(trackOf([ok, bad('x'), ok])).toMatchObject({ runs: 3, ok: 2, failed: 1, failing: 0, lastError: 'x' })
  expect(trackOf([bad('b'), bad('a'), ok])).toMatchObject({ failed: 2, failing: 2, lastError: 'b' })
  expect(trackOf([bad('only')]).failing).toBe(1)
})

test('a routine is offered by its id alone until it has run, then with how it went', () => {
  expect(labelOf('leads', [])).toBe('leads')
  expect(labelOf('leads', [ok, ok])).toBe('leads (2 ok)')
  expect(labelOf('leads', [bad('timeout'), ok])).toBe('leads (1 ok, 1 failed; its last run failed: timeout)')
  expect(labelOf('leads', [bad('404'), bad('404'), ok])).toContain('failed its last 2 runs: 404; revise or replace it')
})

test('a brief that names a failing routine carries its program and errors; others are unchanged', () => {
  const env = {
    ids: ['leads', 'tidy'],
    runs: (id) => (id === 'leads' ? [bad('selector gone'), bad('selector gone'), ok] : [ok]),
    source: (id) => `// ${id}\nawait zod.web.read()`,
  }
  const out = reviseContext('Revise the routine leads so it finds the new selector', env)
  expect(out).toContain('failed its last 2 runs')
  expect(out).toContain('// leads')
  expect(out).toContain('- selector gone')
  expect(out).toContain('whole corrected program')
  expect(reviseContext('Write a routine that tidies the desktop', env)).toBe('Write a routine that tidies the desktop')
  expect(reviseContext('Revise tidy', env)).toBe('Revise tidy') // named, but it works
  expect(reviseContext('leadsfoo is unrelated', env)).toBe('leadsfoo is unrelated') // an id inside another word is not a mention
})
