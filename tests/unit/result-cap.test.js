// What one tool call hands back to the model is capped, because every later step re-reads it; a script and a paging tool get everything.
import { expect, test } from 'bun:test'
import { capResult, RESULT_CAP } from '../../src/server/capability/bridge.js'

const out = (text) => ({ output: [{ type: 'text', text }], isError: false })

test('a long result keeps its start and its end and says how much was left out', () => {
  const long = `START${'x'.repeat(RESULT_CAP * 3)}END`
  const r = capResult('records_find', out(long))
  const t = r.output[0].text
  expect(t.length).toBeLessThan(RESULT_CAP + 300)
  expect(t.startsWith('START')).toBe(true)
  expect(t.endsWith('END')).toBe(true)
  expect(t).toContain('characters left out to save tokens')
  expect(t).toContain('routine_run')
})

test('a short result, a paging tool and a non-text result are left untouched', () => {
  const short = out('hello')
  expect(capResult('records_find', short)).toBe(short)
  const long = out('y'.repeat(RESULT_CAP * 2))
  expect(capResult('web_fetch', long)).toBe(long)
  expect(capResult('file_read', long)).toBe(long)
  const image = { output: [{ type: 'image', data: 'z'.repeat(RESULT_CAP * 2) }] }
  expect(capResult('browser_screenshot', image)).toBe(image)
})
