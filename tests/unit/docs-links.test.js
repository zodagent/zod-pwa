import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildGraph } from '../../src/shared/links.js'

// The repo's own documents are a small notebook: [[RELEASING]] finds RELEASING.md, [[CONTRACT]] finds src/zod/CONTRACT.md. This keeps them linked.
const root = join(import.meta.dir, '../..')
const DOCS = [
  'README.md',
  'CLAUDE.md',
  'AGENTS.md',
  'RELEASING.md',
  '.github/SECURITY.md',
  '.github/CONTRIBUTING.md',
  '.github/CODE_OF_CONDUCT.md',
  'CHANGELOG.md',
  'src/zod/CONTRACT.md',
  'src/server/README.md',
  'src/client/README.md',
  'src/zod/README.md',
  '.github/PULL_REQUEST_TEMPLATE.md',
]
const graph = buildGraph(DOCS.map((path) => ({ path, text: readFileSync(join(root, path), 'utf8') })))

test('every [[link]] in the documents finds a document', () => {
  expect(graph.unresolved).toEqual([])
})

test('every document is linked from another, and links to another', () => {
  const linked = new Set(graph.links.flatMap((l) => [l.from, l.to]))
  expect(DOCS.filter((d) => !linked.has(d))).toEqual([])
  expect(DOCS.filter((d) => !graph.links.some((l) => l.from === d))).toEqual([])
})
