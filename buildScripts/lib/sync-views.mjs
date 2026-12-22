// Syncs the built SPA (dist-desktop) into every location electrobun resolves
// `views://mainview/index.html` from. This makes `bunx electrobun run` work
// after a plain `bun run build` — no separate `bunx electrobun build` required —
// which permanently fixes the "File not found: mainview/index.html" error.
//
// Syncing is a MIRROR, not an accumulate-copy: anything in a destination that
// isn't part of the fresh dist is deleted first. Without this, every build left
// its old content-hashed `assets/index-*.{js,css}` behind (~230 MB of stale
// bundles accumulated in app/mainview/assets alone).

import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { findAppDirs } from './find-app-dirs.mjs'
import { ROOT } from './paths.js'

// Electrobun compiles the `views.mainview.entrypoint` (the native bridge
// preload, e.g. electrobun-webview-bridge.js) into the view directory. It is
// NOT part of dist-desktop, so the mirror copy below must never delete it —
// otherwise window.zodDesktop (and the window-control RPCs) silently vanish.
// boot-paint.js is likewise not a build output — main.js (re)writes it fresh
// on every launch (see src/server/hub/boot-paint.js) — so a rebuild between
// launches shouldn't strip it either.
const PROTECTED = [/^electrobun-.*\.js$/, /-bridge\.js$/, /^boot-paint\.js$/]

function pruneStale(src, dest) {
  let removed = 0
  const drop = (p) => {
    try {
      rmSync(p, { recursive: true, force: true })
      removed++
    } catch {
      // locked by OneDrive mid-conversion: the copy's retry below waits for it to settle
    }
  }
  const walk = (s, d) => {
    for (const name of readdirSync(d)) {
      const dp = join(d, name)
      const sp = join(s, name)
      const isProtected = PROTECTED.some((re) => re.test(name))
      if (!existsSync(sp)) {
        if (isProtected) continue
        drop(dp)
        continue
      }
      let dStat
      try {
        dStat = statSync(dp)
      } catch {
        // A destination entry that cannot be read (a broken link, or a cloud placeholder OneDrive is converting right now) can
        // never be part of a valid mirror: it is a build output, so drop it and let the copy put it back.
        if (!isProtected) drop(dp)
        continue
      }
      let sStat
      try {
        sStat = statSync(sp)
      } catch {
        continue // the source is the one mid-conversion: leave the destination alone
      }
      if (dStat.isDirectory() !== sStat.isDirectory()) {
        // The fresh build has a folder where the destination has a file (or the other way round): replace it.
        if (!isProtected) drop(dp)
        continue
      }
      if (dStat.isDirectory()) walk(sp, dp)
    }
  }
  if (existsSync(dest)) walk(src, dest)
  return removed
}

// OneDrive's Files On-Demand (this repository lives in a synced folder) turns every newly written file into a cloud placeholder
// within seconds; while that conversion runs, the path exists but stat cannot see it, so cpSync's mkdir throws EEXIST. Wait for it
// to settle and take out whatever is in the way, instead of failing the whole build on a moment of sync.
const settle = (ms) => {
  const wake = new Int32Array(new SharedArrayBuffer(4))
  Atomics.wait(wake, 0, 0, ms)
}

function copyMirror(dist, dest) {
  for (let attempt = 0; ; attempt++) {
    try {
      cpSync(dist, dest, { recursive: true })
      return
    } catch (e) {
      if (e.code !== 'EEXIST' || !e.path || attempt >= 12) throw e
      try {
        rmSync(e.path, { recursive: true, force: true })
      } catch {}
      settle(250)
    }
  }
}

function mirrorCopy(dist, dest) {
  mkdirSync(dest, { recursive: true })
  const removed = pruneStale(dist, dest)
  copyMirror(dist, dest)
  if (removed) console.log(`[sync-views] pruned ${removed} stale file(s) from ${relative(ROOT, dest)}`)
}

export function syncViews() {
  const dist = join(ROOT, 'dist-desktop')
  if (!existsSync(dist)) return

  // Built native bundles: build/<platform>/<app>/Resources/app
  for (const appDir of findAppDirs()) {
    mirrorCopy(dist, join(appDir, 'views', 'mainview'))
  }

  // Dev flat-files: electrobun run in dev mode serves from project-root <app>/
  for (const rel of ['mainview', join('views', 'mainview')]) {
    mirrorCopy(dist, join(ROOT, 'app', rel))
  }

  console.log('[sync-views] synced dist-desktop -> views/mainview (bundle + dev flat-files)')
}
