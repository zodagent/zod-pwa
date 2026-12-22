import { afterAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { fileName, locks, readJson, withLock, writeAtomic, writeJson } from '../../../src/server/core/files.js'

const root = mkdtempSync(join(tmpdir(), 'zod-files-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
const lockDir = (name) => join(process.env.ZOD_DATA_DIR, 'locks', name)

describe('plain files', () => {
  test('a name from outside is one safe file name, and nothing in it can climb out', () => {
    expect(fileName('run-1.2_x')).toBe('run-1.2_x')
    expect(fileName('a/b:c d')).toBe('a_b_c_d')
    expect(fileName('..')).toBe('_')
    expect(fileName('')).toBe('_')
  })

  test('a write leaves no temporary file behind and replaces whole files', () => {
    const dir = join(root, 'w')
    for (let i = 0; i < 20; i++) writeAtomic(join(dir, 'k.txt'), `value ${i}`)
    expect(readFileSync(join(dir, 'k.txt'), 'utf8')).toBe('value 19')
    expect(readdirSync(dir)).toEqual(['k.txt'])
  })

  test('JSON round-trips, and a missing or broken file gives the fallback', () => {
    const f = join(root, 'j', 'a.json')
    writeJson(f, { a: [1, 2], b: 'x' })
    expect(readJson(f)).toEqual({ a: [1, 2], b: 'x' })
    expect(readJson(join(root, 'j', 'none.json'), [])).toEqual([])
    writeFileSync(f, '{broken')
    expect(readJson(f, 'fallback')).toBe('fallback')
  })

  test('a lock shows who holds it and why, and is released afterwards', () => {
    const seen = []
    withLock('doc', () => seen.push(locks()), 'editing the doc')
    expect(seen[0]).toHaveLength(1)
    expect(seen[0][0]).toMatchObject({ name: 'doc', why: 'editing the doc' })
    expect(locks()).toEqual([])
  })

  test('a lock whose holder died is taken over', () => {
    mkdirSync(lockDir('old'), { recursive: true })
    writeFileSync(join(lockDir('old'), 'who'), JSON.stringify({ by: 'dead', since: Date.now() - 60_000 }))
    expect(withLock('old', () => 'ok')).toBe('ok')
    expect(existsSync(lockDir('old'))).toBe(false)
  })

  test('threads that read, change and write the same file never lose an update', async () => {
    const file = join(root, 'counter.txt')
    writeAtomic(file, '0')
    const code = `
      const { parentPort, workerData } = require('node:worker_threads')
      import(workerData.mod).then(({ withLock, writeAtomic }) => {
        const fs = require('node:fs')
        for (let i = 0; i < 40; i++) withLock('counter', () => writeAtomic(workerData.file, String(Number(fs.readFileSync(workerData.file, 'utf8')) + 1)))
        parentPort.postMessage('done')
      })`
    const mod = join(import.meta.dir, '../../../src/server/core/files.js')
    const run = () =>
      new Promise((resolve, reject) => {
        const w = new Worker(code, { eval: true, workerData: { mod, file }, env: process.env })
        w.on('message', resolve)
        w.on('error', reject)
      })
    await Promise.all([run(), run(), run(), run()])
    expect(readFileSync(file, 'utf8')).toBe('160')
  }, 30_000)
})
