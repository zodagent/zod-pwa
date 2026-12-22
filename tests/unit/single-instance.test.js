import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { acquireInstance } from '../../src/server/desktop/single-instance.js'

const dir = mkdtempSync(join(tmpdir(), 'zod-instance-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('one Zod at a time', () => {
  test('the first start owns the lock, a second one is told to end', () => {
    const a = acquireInstance(dir, { pid: 111, isAlive: () => true })
    expect(a.first).toBe(true)
    const b = acquireInstance(dir, { pid: 222, isAlive: (p) => p === 111 })
    expect(b.first).toBe(false)
    a.release()
  })
  test('a lock left by a process that is gone is taken over', () => {
    writeFileSync(join(dir, 'zod-app.lock'), JSON.stringify({ pid: 999, at: Date.now() - 60_000 }))
    const c = acquireInstance(dir, { pid: 333, isAlive: () => false })
    expect(c.first).toBe(true)
    c.release()
  })
  test('a damaged lock is taken over', () => {
    writeFileSync(join(dir, 'zod-app.lock'), '{not json')
    const d = acquireInstance(dir, { pid: 444, isAlive: () => true })
    expect(d.first).toBe(true)
    d.release()
  })
  test('release lets the next start in', () => {
    const a = acquireInstance(dir, { pid: 555, isAlive: () => true })
    a.release()
    const b = acquireInstance(dir, { pid: 666, isAlive: () => true })
    expect(b.first).toBe(true)
    b.release()
  })
})
