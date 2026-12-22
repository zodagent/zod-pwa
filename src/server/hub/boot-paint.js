// ZOD Agent — writes the splash screen's pre-paint CSS values, fresh, on
// every launch (Bun-side, synchronous file access via appSettings()).
//
// The webview's own localStorage-based anti-flash cache (see
// src/shared/stores/settings.js's _cacheBootPaint() and
// src/client/ui/views/head.html) is NOT reliable enough on its own for this:
// 1. It depends on the CEF/WebKit renderer having actually flushed the write
//    to disk before the process ends, which is neither instant nor
//    guaranteed on every shutdown path.
// 2. A cached custom/cached wallpaper URL bakes in that run's loopback
//    hub port (http://127.0.0.1:<port>/zwall/...) — the hub picks its port
//    via a retry loop, so a later launch can land on a different port,
//    leaving the cached URL 404ing until the live app re-resolves it.
//
// This module sidesteps both problems: main.js already knows the CURRENT
// launch's exact hub URL synchronously, before the window is even created, so
// it can compute the correct --wallpaper/--panel-* values directly from the
// durable settings document and write them to a small generated file
// the page loads before First paint — no dependency on a previous webview
// run's storage having survived anything.
import { existsSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createLogger } from '../core/logger.js'
import { appSettings } from '../core/settings.js'

const log = createLogger('BootPaint')

// Mirrors defaults() in src/shared/stores/settings.js. On a genuinely fresh
// install the settings document is empty (nothing has ever been
// saved — the client only applies defaults() in memory, on its own first
// run) — appSettings() here returns {}, so
// s.wallpaper was `undefined` and resolveWallpaperCss() correctly-but-
// unhelpfully returned "none". That's why the splash showed no background
// at all on first launch: this module can't see the client's in-memory
// defaults, only what's actually been persisted. Falling back to the same
// default here keeps the splash's first paint consistent with what the app
// itself will show a moment later.
const DEFAULT_WALLPAPER = '' // no wallpaper is built in: the app picks a random one on its first run

// Mirrors BUNDLED_WALLPAPER_IDS/BUNDLED_WALLPAPER_VERSION in
// src/shared/stores/settings.js — bump both together whenever a bundled
// wallpaper's bytes are replaced, so the splash's pre-paint doesn't serve a
// browser-cached stale copy either.
const BUNDLED_WALLPAPER_IDS = new Set(['gradiantBlue.jpg', 'zod.jpg'])
const BUNDLED_WALLPAPER_VERSION = 5

function isYouTubeUrl(src) {
  return typeof src === 'string' && /(youtube\.com|youtu\.be)/i.test(src)
}

// A wallpaper saved before video-wallpaper support was removed can still
// point at a .mp4/.webm/.mov src — CSS background-image can't render a
// video, so painting that here would leave the splash's --wallpaper var
// pointing at nothing (silently blank) instead of falling through to "none".
function isVideoSrc(src) {
  return typeof src === 'string' && /\.(mp4|webm|mov|m4v)($|\?)/i.test(src)
}

// Mirrors settings.js's wUrl()/wCssPath, minus the "hub not resolved yet"
// branch — this always runs with the final hub URL already known.
function resolveWallpaperCss(wallpaperId, wallpapers, hubUrl) {
  if (!wallpaperId) return 'none'
  const wp = (wallpapers || []).find((w) => w.id === wallpaperId)
  let src = wp ? wp.src || wallpaperId : wallpaperId
  // Rewrite a stale loopback origin from a previous launch (different hub
  // port) to this launch's real hub URL — see file header.
  if (typeof src === 'string') {
    src = src.replace(/^https?:\/\/127\.0\.0\.1:\d+/i, hubUrl).replace(/^https?:\/\/localhost:\d+/i, hubUrl)
  }
  if ((wp && (wp.youtube || wp.video)) || isYouTubeUrl(src) || isVideoSrc(src)) return 'none'
  if (/^(https?:|data:|\/)/i.test(src)) return `url(${src})`
  const bust = BUNDLED_WALLPAPER_IDS.has(src) ? `?v=${BUNDLED_WALLPAPER_VERSION}` : ''
  return `url(${hubUrl}/zwall-asset/${src}${bust})`
}

export function writeBootPaint(hubUrl) {
  try {
    const s = appSettings()
    const paint = {
      wallpaper: resolveWallpaperCss(s.wallpaper ?? DEFAULT_WALLPAPER, s.wallpapers, hubUrl),
      // Consumed by canvasBackdrop.js's `pending` check (via
      // window.__pendingBackdropConfig, set below) so the splash's own
      // pattern canvas (#bg-splash-canvas) starts on the real pattern
      // instead of the hardcoded { pattern: 'none', opacity: 55 } default.
      // with no wallpaper the splash shows the penrose pattern, so it is never a flat empty page (the app itself keeps the pattern the person chose)
      bgPattern:
        (s.bgPattern ?? 'none') === 'none' &&
        resolveWallpaperCss(s.wallpaper ?? DEFAULT_WALLPAPER, s.wallpapers, hubUrl) === 'none'
          ? 'penrose'
          : (s.bgPattern ?? 'none'),
      patternOpacity: 55,
    }
    const js =
      'window.__zodBootPaint = ' +
      JSON.stringify(paint) +
      ';' +
      'window.__pendingBackdropConfig = { pattern: ' +
      JSON.stringify(paint.bgPattern) +
      ', opacity: ' +
      JSON.stringify(paint.patternOpacity) +
      ' };'
    const here = dirname(fileURLToPath(import.meta.url))
    // main.js lives at <appRoot>/bun/index.js at runtime; views/mainview is
    // its sibling — see electrobun.config.ts (build.bun vs build.views).
    const viewsDir = join(here, '..', 'views', 'mainview')
    if (!existsSync(viewsDir)) {
      log.warn('writeBootPaint: views dir not found, skipping', viewsDir)
      return
    }
    writeFileSync(join(viewsDir, 'boot-paint.js'), js)
    log.debug('writeBootPaint: wrote', paint)
  } catch (e) {
    log.error('writeBootPaint failed:', e?.message || e)
  }
}
