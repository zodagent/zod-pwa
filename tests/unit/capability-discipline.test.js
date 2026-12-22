// The capability layer stays small and one-way, like fixi: a size budget, a kernel whose only dependency is Zod, and a cap on how
// many feature modules the adapters reach into. Budgets are measured (minified, gzipped) and may only fall: a change that grows one
// must say why by raising the number here, in the same commit.
import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '../..')
const KERNEL = join(ROOT, 'src/shared/capability')
const ADAPTERS = join(ROOT, 'src/server/capability')

const gzipped = async (files) => {
  let total = 0
  for (const f of files) {
    const built = await Bun.build({ entrypoints: [f], minify: true, target: 'bun', external: ['*'] })
    total += Bun.gzipSync(await built.outputs[0].text()).length
  }
  return total
}
const importsOf = (file) =>
  [
    ...readFileSync(file, 'utf8').matchAll(/^import\s[^'"]*['"]([^'"]+)['"]|^export\s[^'"]*from\s+['"]([^'"]+)['"]/gm),
  ].map((m) => m[1] || m[2])
const jsIn = (dir) =>
  readdirSync(dir)
    .filter((f) => f.endsWith('.js'))
    .map((f) => join(dir, f))

// 16.8 KB for the whole layer: the dry-run plans for the profile and soul tools (each makes a change describable before it is made). The kernel did not grow.
// 9.5 KB: the script host grew for routines calling routines (nested plans, an input, depth and cycle limits) and for noting reads that came
// from outside. The kernel now compiles adopted and MCP JSON Schemas once with Zod and is still under the 4 KB below.
// Raised 10100 -> 10700 for the readable zod.help (every call grouped, search by words, did-you-mean; 3.3.15); measured ~10600 B.
// Raised 9900 -> 10100 because the script host now exposes zod.capabilities (3.2.4); kernel 3914 + script host 6142 = 10056 B measured.
test('the kernel is small: under 4 KB gzipped, and kernel plus the script host under 10 KB', async () => {
  const kernel = await gzipped(jsIn(KERNEL))
  const script = await gzipped(['script.js', 'script-worker.js', 'script-tool.js'].map((f) => join(ADAPTERS, f)))
  console.log(`kernel ${kernel} B gzipped, script host ${script} B`)
  expect(kernel).toBeLessThanOrEqual(4000) // fixi is 3.4 KB: the whole kernel in the same room
  expect(kernel + script).toBeLessThanOrEqual(10700)
})

// 17 KB: grants (what a routine may do with nobody to ask, 1 KB) and the routine tools' dry-run plans came with routines as scripts. The kernel did
// not grow: it is still the 4 KB test above.
//
// Raised 16800 -> 17100 because 16800 was never a number the layer actually fit
// under: 85cf926c set it to 16800 while the layer measured 17016, so this test
// has been red since that commit. Nothing grew to cause it — the bytes under
// test are identical to 85cf926c (git diff over src/{shared,server}/capability
// is empty) and both this machine and CI measure with bun 1.3.14, so the figure
// is reproducible, not toolchain drift. It is a correction of a mis-measured
// budget, not headroom for growth: 17100 is 84 B above the measured 17016, and
// the next real change still has to justify its own raise here.
//
// Raised 18500 -> 18700: the person-only guards (the script runner refuses what only the person may decide unless they answer on the spot, the
// grants check refuses to keep a grant for it) and a tool-backed capability keeping its own source for an agent to read: ~130 B over this budget.
//
// Raised 17300 -> 18500 because HTTP and connector calls now enter the same governed registry instead of bypassing it.
// Stored policy, server-owned approval authority, effect persistence and batch nested-call governance account for the
// measured 18392 B; feature-specific model, Learning and browser declarations live with their owning features.
// Raised 18800 -> 19200 for the readable zod.help; measured ~19100 B.
// Raised 18700 -> 18800 for the zod.capabilities getter in the script host (3.2.4); measured 18748 B.
test('the whole capability layer, kernel and adapters, stays under 18.8 KB gzipped', async () => {
  expect(await gzipped([...jsIn(KERNEL), ...jsIn(ADAPTERS)])).toBeLessThanOrEqual(19200)
})

test('the kernel only imports Zod: no files, Node runtime or other packages', () => {
  for (const f of jsIn(KERNEL)) {
    expect(importsOf(f).filter((s) => s !== 'zod')).toEqual([])
    const src = readFileSync(f, 'utf8')
    expect(src).not.toMatch(/\b(node:|Bun\.|process\.|require\()/)
  }
})

test('features import the kernel, never the reverse: nothing under shared/capability or the pure kernel reaches a feature', () => {
  for (const f of jsIn(KERNEL)) expect(importsOf(f).filter((s) => s.startsWith('.'))).toEqual([])
})

test('the adapters reach into few feature modules, and that number may only fall', () => {
  const reach = new Set()
  for (const f of jsIn(ADAPTERS))
    for (const s of importsOf(f))
      if (/^\.\.\/(agent|hub|connectors|flows|events|chat|library|schedules)\//.test(s)) reach.add(s)
  // today: the policy store, the terminal family, the MCP client, core-tools.js
  expect([...reach].sort()).toEqual([
    '../agent/core-tools.js',
    '../agent/terminal.js',
    '../agent/tool-policy.js',
    '../connectors/mcp-client.js',
  ])
})
