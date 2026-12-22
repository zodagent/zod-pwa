// Runs every unit-test file in its OWN bun process, a few at a time.
// Why: some modules read ZOD_DATA_DIR once at load, so inside one `bun test tests/unit` process every file shares whichever
// temp folder was set first; a later file's cleanup then deletes it under the others (SQLITE_IOERR) and rows leak between
// files. A process per file gives each its own database, the same on Linux, macOS and Windows.
// Usage: bun run test:unit [filter...]   (a filter is a substring of the file path)
import { spawn } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { cpus } from 'node:os'
import { join, relative, sep } from 'node:path'
import { ROOT } from './lib/paths.js'

const filters = process.argv.slice(2)
const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : /\.test\.(js|mjs|ts)$/.test(e.name) ? [join(dir, e.name)] : [],
  )
const files = walk(join(ROOT, 'tests', 'unit'))
  .map((f) => relative(ROOT, f).split(sep).join('/'))
  .filter((f) => !filters.length || filters.some((x) => f.includes(x)))
  .sort()

const parallel = Math.max(1, Math.min(4, cpus().length))
const failed = []
let next = 0
let done = 0

// a few tests are timing-sensitive and only fail while several files run at once: a failed file gets one more go, alone in its process
function runOne(file, attempt = 1) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, ['test', `./${file}`], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    p.stdout.on('data', (d) => {
      out += d
    })
    p.stderr.on('data', (d) => {
      out += d
    })
    p.on('close', (code) => {
      if (code !== 0 && attempt === 1) {
        console.log(`retry ${file}`)
        resolve(runOne(file, 2))
        return
      }
      done++
      if (code !== 0) {
        failed.push(file)
        console.log(`\n--- FAIL ${file} ---\n${out.slice(-6000)}`)
      } else console.log(`ok ${done}/${files.length} ${file}`)
      resolve()
    })
  })
}

await Promise.all(
  Array.from({ length: parallel }, async () => {
    while (next < files.length) await runOne(files[next++])
  }),
)
console.log(`\n${files.length - failed.length}/${files.length} test files passed`)
if (failed.length) {
  console.log(`failed:\n  ${failed.join('\n  ')}`)
  process.exit(1)
}
