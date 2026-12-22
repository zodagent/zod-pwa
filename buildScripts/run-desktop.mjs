// Zod Agent — desktop launcher wrapper.
// On Linux, WebKitGTK (Electrobun's native webview renderer) tries to use an
// X11/GLX hardware GL context. When that context can't be created (no GPU
// drivers, headless/Xvfb, remote sessions, broken Mesa), the webview throws
// "X11 Error: GLXBadWindow" and NEVER PAINTS — the app opens to a blank screen
// even though all JS booted fine. Forcing WebKit's software rasterizer (CPU,
// no GL) makes the UI render reliably on every Linux setup. This wrapper sets
// that env before spawning `electrobun run`, so every launch path is covered.

import { spawn } from 'node:child_process'
import { applyLinuxEnv } from './lib/linux-env.js'
import { ROOT } from './lib/paths.js'

const child = spawn('bunx', ['electrobun', 'run', ...process.argv.slice(2)], {
  stdio: 'inherit',
  cwd: ROOT,
  env: applyLinuxEnv({ ...process.env }),
})

child.on('exit', (code) => process.exit(code ?? 0))
child.on('error', (err) => {
  console.error('[run-desktop] failed to start electrobun:', err)
  process.exit(1)
})
