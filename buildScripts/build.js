// Zod Agent — single Bun-native build for the DESKTOP app.
//
// There is only one app: a native desktop shell. Its build produces ONE folder
// (dist-desktop) containing the desktop window SPA (built from
// src/client/runtime/bootstrap.js).
//
// No separate web/extension/pairing platforms exist anymore.

import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { build as bunBuild } from 'bun'
import { envDefines } from './lib/env-defines.js'
import { ROOT } from './lib/paths.js'
import { syncViews } from './lib/sync-views.mjs'

const _pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8'))
const DIST = join(ROOT, 'dist-desktop')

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
    // branding/ is desktop-packaging input (electrobun.config.ts reads it from
    // the source tree); the web app never serves it, so it is not copied here.
    if (name === 'branding') continue
    cpSync(join(pub, name), join(dist, name), { recursive: true })
  }
}

function writeSpa(dist, { entry, scriptSrc, extraScript }) {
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
    html = html.replace(/(href|src)="\/(?!\/)/g, (_m, attr) => `${attr}="./`)
    if (extraScript) html = html.replace('</body>', `${extraScript}\n</body>`)
    writeFileSync(join(dist, 'index.html'), html)
    return { js }
  })()
}

async function main() {
  // Always start from zero — never build on top of a previous output.
  rmSync(DIST, { recursive: true, force: true })
  mkdirSync(DIST, { recursive: true })

  // 1) Desktop window SPA (file-based storage bridge).
  //    extraScript loads the Electrobun view preload (electrobun-webview-bridge.js,
  //    built separately by `electrobun build`/`electrobun dev` from
  //    electrobun.config.ts's views.mainview.entrypoint into this same
  //    views/mainview/ folder — see syncViews()) so window.zodDesktop's
  //    win*() methods (minimize/maximize/close) actually get defined.
  const win = await writeSpa(DIST, {
    entry: join(ROOT, 'src/client/three/boot.js'),
    scriptSrc: `src="/src/client/three/boot.js"`,
    extraScript: `<script src="./electrobun-webview-bridge.js"></script>`,
  })
  console.log('desktop ->', relative(ROOT, DIST), `(js=${win.js})`)

  // 2) version.json — the auto-updater (src/server/desktop/updater.js) compares
  //    the running app's bundled copy against the one published in the release.
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8'))
  writeFileSync(
    join(DIST, 'version.json'),
    JSON.stringify({ version: pkg.version, build: new Date().toISOString() }, null, 2),
  )
  console.log('version ->', pkg.version)

  // Keep every electrobun view-resolution target in sync so `bunx electrobun run`
  // works after a plain `bun run build` (no separate `electrobun build` needed).
  syncViews()

  // the Chrome extension travels inside the server code (agent/extension-pack.js): repack it with every build
  const packed = Bun.spawnSync([process.execPath, 'run', join(ROOT, 'buildScripts/pack-extension.mjs')], {
    stdout: 'inherit',
  })
  if (packed.exitCode !== 0) throw new Error('could not pack the Chrome extension')

  console.log('build complete')
}

await main()
