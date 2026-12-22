import { expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

// There is no plugin system: Zod's parts live in src/server/<name> and src/client/<name>, and nothing imports from a plugin folder.
const root = join(import.meta.dir, '../../src')
const walk = (d) =>
  readdirSync(d).flatMap((n) => {
    const p = join(d, n)
    return statSync(p).isDirectory() ? walk(p) : /\.(m?js)$/.test(n) ? [p] : []
  })
const core = [...walk(join(root, 'server')), ...walk(join(root, 'shared')), ...walk(join(root, 'client'))]
const IMPORT = /(?:from\s*|import\s*\(\s*|import\s+)['"]([^'"]*\/plugins\/[^'"]*)['"]/g

test('there is no src/plugins folder and nothing imports from one', () => {
  expect(existsSync(join(root, 'plugins'))).toBe(false)
  const found = []
  for (const f of core) {
    const s = readFileSync(f, 'utf8')
    for (const m of s.matchAll(IMPORT)) found.push(`${relative(root, f)} -> ${m[1]}`)
  }
  expect(found).toEqual([])
})

test('the offline engine is not in core: src/server has no local/ folder', () => {
  expect(readdirSync(join(root, 'server')).includes('local')).toBe(false)
})
