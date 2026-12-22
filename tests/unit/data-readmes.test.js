import { expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DATA_READMES, seedDataReadmes } from '../../src/server/core/data-readmes.js'
import { buildGraph } from '../../src/shared/links.js'

test('every folder of the data tree gets a README once, never overwritten', () => {
  const base = mkdtempSync(join(tmpdir(), 'zod-readmes-'))
  try {
    const wrote = seedDataReadmes(base)
    expect(wrote.length).toBe(Object.keys(DATA_READMES).length + 4) // and ZOD.md, SETTINGS.md, AGENTS.md, CLAUDE.md at the root
    expect(readFileSync(join(base, 'ZOD.md'), 'utf8')).toContain('Prove yourself to yourself')
    expect(readFileSync(join(base, 'CLAUDE.md'), 'utf8')).toBe('@AGENTS.md\n')
    writeFileSync(join(base, 'AGENTS.md'), 'my own notes') // the person's file is never rewritten, the mirror always is
    writeFileSync(join(base, 'ZOD.md'), 'drifted')
    expect(seedDataReadmes(base)).toEqual(['ZOD.md'])
    expect(readFileSync(join(base, 'AGENTS.md'), 'utf8')).toBe('my own notes')
    for (const dir of Object.keys(DATA_READMES)) expect(existsSync(join(base, dir, 'README.md'))).toBe(true)
    writeFileSync(join(base, 'state/README.md'), 'mine')
    expect(seedDataReadmes(base)).toEqual([])
    expect(readFileSync(join(base, 'state/README.md'), 'utf8')).toBe('mine')
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('the READMEs of the data tree link to each other and every link finds a README', () => {
  const files = Object.entries(DATA_READMES).map(([dir, text]) => ({ path: `${dir}/README.md`, text }))
  const graph = buildGraph(files)
  expect(graph.unresolved).toEqual([])
  const linked = new Set(graph.links.flatMap((l) => [l.from, l.to]))
  expect(files.filter((f) => !linked.has(f.path))).toEqual([])
})
