// Every failure the stress lab ever recorded is a permanent regression test: replayed deterministically, it must now pass. The machinery is tested on a fixture made here.
import { describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { replayFixture } from '../../buildScripts/blind/replay.mjs'
import { scenario } from '../../src/client/runtime/micro/blind/levels.js'

const dir = new URL('../../research/blind-controller/fixtures/regressions/', import.meta.url).pathname

describe('regression fixtures', () => {
  test('a recorded sequence replays identically, and a clean one passes', () => {
    const seed = 811 * 3 + 2
    const fx = {
      seed,
      scenario: scenario(7, seed, 'test'),
      orders: Array.from({ length: 40 }, (_, i) => ({ op: i % 16, target: i % 3, agent: i % 2 })),
    }
    expect(replayFixture(fx)).toBeNull()
    expect(replayFixture(fx)).toBeNull()
  })
  test('every fixture the stress lab ever kept now passes', () => {
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : []
    for (const f of files) expect(replayFixture(JSON.parse(readFileSync(join(dir, f), 'utf8'))), f).toBeNull()
  })
})
