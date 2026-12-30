// The daemon's hub sidecar as ONE file for Bun: `bun run build:hub [out.js]` (default dist-hub/zod-hub.js). zod-daemon embeds a copy of it (zod-daemon/hubhost/zod-hub.js) and
// runs it with the Bun runtime it already installs for routines. The file holds the same hub the page runs (src/client/runtime/browser-hub), so the two cannot drift: rebuild and
// copy it when the hub changes. Prints the file's SHA-256, which the daemon's test compares with its embedded copy.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { build } from 'bun'
import { ROOT } from './lib/paths.js'

const out = resolve(process.argv[2] || `${ROOT}/dist-hub/zod-hub.js`)
const res = await build({
  entrypoints: [`${ROOT}/src/client/runtime/hub-host/main.js`],
  target: 'bun',
  minify: false, // readable: it is a file the person's computer runs, and a diff of it is reviewable
  sourcemap: 'none',
})
if (!res.success) {
  process.stderr.write(`${res.logs.map((l) => l.message).join('\n')}\n`)
  process.exit(1)
}
const text = await res.outputs[0].text()
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, text)
const sha = createHash('sha256').update(readFileSync(out)).digest('hex')
process.stdout.write(`${out}\n${sha}  ${text.split('\n').length} lines\n`)
