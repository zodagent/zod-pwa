// Zod: the static site build (the app is a PWA that runs in the browser; there is no server).
//
// There is only one app: a native desktop shell. Its build produces ONE folder
//
// src/client/runtime/bootstrap.js).
//
// No separate web/extension/pairing platforms exist anymore.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { build as bunBuild } from 'bun'
import { envDefines } from './lib/env-defines.js'
import { ROOT } from './lib/paths.js'

const _pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8'))
// ZOD_DIST=/some/folder builds there instead (two people building at once would delete each other's dist/)
const DIST = process.env.ZOD_DIST ? resolve(process.env.ZOD_DIST) : join(ROOT, 'dist')

async function bundleJs({ entry, outdir, naming, target = 'browser', minify = true, external = [] }) {
  const res = await bunBuild({
    entrypoints: [entry],
    outdir,
    naming,
    target,
    minify,
    external,
    define: envDefines(true),
  })
  if (res.logs.some((l) => l.level === 'error')) throw new Error(res.logs.map((l) => l.message).join('\n'))
  const out = res.outputs[0]
  return out ? relative(outdir, out.path) : null
}

function readdirSafe(dir) {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

function copyPublic(dist) {
  const pub = join(ROOT, 'src/client/assets')
  for (const name of readdirSafe(pub)) {
    cpSync(join(pub, name), join(dist, name), { recursive: true })
  }
}

function writeSpa(dist, { entry, scriptSrc }) {
  return (async () => {
    // three.js stays a bare import: index.html's import map points it at the vendored copy in vendor/
    const js = await bundleJs({
      entry,
      outdir: dist,
      naming: 'assets/index-[hash].js',
      external: ['three'],
    })
    copyPublic(dist)
    let html = readFileSync(join(ROOT, 'src/client/three', 'index.html'), 'utf-8')
    html = html.replace(scriptSrc, `src="./${js}"`)
    // the splash runs before the app loads: it gets the braille effects engine inline (the same file the app imports, as a plain script)
    const fx = readFileSync(join(ROOT, 'src/shared/braille-fx.js'), 'utf-8')
      .replace(/^\s*\/\/.*$/gm, '')
      .replace('export const brailleFx =', 'window.__brailleFx =')
    html = html.replace('/*__BRAILLE_FX__*/', () => fx)
    html = html.replace(/(href|src)="\/(?!\/)/g, (_m, attr) => `${attr}="./`)
    writeFileSync(join(dist, 'index.html'), html)
    return { js }
  })()
}

async function main() {
  // Always start from zero: never build on top of a previous output.
  rmSync(DIST, { recursive: true, force: true })
  mkdirSync(DIST, { recursive: true })

  const app = await writeSpa(DIST, {
    entry: join(ROOT, 'src/client/three/boot.js'),
    scriptSrc: `src="/src/client/three/boot.js"`,
  })
  console.log('app ->', relative(ROOT, DIST), `(js=${app.js})`)
  // the hub runs in a worker (a hidden tab does not slow it): its own bundle, named in version.json for the page to start
  const worker = await bundleJs({
    entry: join(ROOT, 'src/client/runtime/browser-hub/worker.js'),
    outdir: DIST,
    naming: 'assets/hub-worker-[hash].js',
  })
  console.log('hub worker ->', worker)

  // version.json: the page compares it with the version it is running to offer "Update now" (runtime/browser-hub)
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8'))
  // the newest CHANGELOG section travels with it, so the chat can answer "What changed?" without asking a model
  const log = existsSync(join(ROOT, 'CHANGELOG.md')) ? readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf-8') : ''
  const head = log.split(/^## \[/m)[1] || ''
  const notes = head
    ? {
        version: /^[^\]]+/.exec(head)?.[0] || '',
        date: /\d{4}-\d{2}-\d{2}/.exec(head.split('\n')[0])?.[0] || '',
        items: head
          .split('\n')
          .filter((l) => l.startsWith('- '))
          .map((l) => l.slice(2).trim()),
      }
    : null
  writeFileSync(
    join(DIST, 'version.json'),
    JSON.stringify({ version: pkg.version, build: new Date().toISOString(), worker, notes }, null, 2),
  )
  // GitHub Pages serves 404.html for unknown paths and must not run Jekyll over the files
  writeFileSync(join(DIST, '.nojekyll'), '')
  console.log('version ->', pkg.version)
  console.log('build complete')
}

await main()
