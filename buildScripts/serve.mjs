// A static server for the built site (dist/): `bun run serve` (then open the address it prints). The app needs nothing else: it runs in the browser.
// PORT=8790 by default. Unknown paths answer index.html's 404 like GitHub Pages does.
import { existsSync, statSync } from 'node:fs'
import { join, normalize } from 'node:path'
import { ROOT } from './lib/paths.js'

const DIST = join(ROOT, 'dist')
const port = Number(process.env.PORT || 8790)
if (!existsSync(join(DIST, 'index.html'))) {
  console.error('dist/ is not built yet: run `bun run build` first')
  process.exit(1)
}
Bun.serve({
  hostname: '127.0.0.1',
  port,
  fetch(req) {
    const { pathname } = new URL(req.url)
    const rel = normalize(decodeURIComponent(pathname)).replace(/^([/\\]|\.\.)+/, '')
    let file = join(DIST, rel)
    if (!file.startsWith(DIST)) return new Response('no', { status: 403 })
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
    if (!existsSync(file)) return new Response('not found', { status: 404 })
    return new Response(Bun.file(file))
  },
})
console.log(`Zod on http://127.0.0.1:${port}`)
