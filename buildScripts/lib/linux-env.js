// Linux rendering + JIT environment for the WebKitGTK webview. Two SEPARATE
// problems live here — do not re-couple them, that was the original bug:
//
// 1. RENDERING: WebKitGTK tries to use an X11/GLX hardware GL context; when
//    that can't be created (no GPU, headless/Xvfb, remote sessions, broken
//    Mesa) the webview never paints — blank screen even though JS booted.
//    Forcing the software rasterizer fixes that, but only machines that
//    actually lack working hardware GL need it — forcing it on every Linux
//    install is needless, measurable self-inflicted slowness on real
//    hardware. So this part IS gated on a real GPU-availability check.
//
// 2. JIT: on this WebKitGTK/JavaScriptCore build, JIT-compiled code has been
//    directly observed to enter a genuine infinite loop with runaway
//    allocation (confirmed live: main thread pegged nowhere near returning,
//    GC helper threads churning, heartbeat instrumentation dead for 30+s
//    straight) on code paths this app hits during normal, passive operation
//    — no user interaction required. Disabling JIT (JSC_useJIT=false /
//    WEBKIT_DISABLE_JIT=1) makes that reproducibly go away; re-enabling it
//    reproducibly brings it back. This was previously believed to only
//    matter "without a GPU" and got bundled into the same
//    hardware-GL-availability check as the rendering fix above — that
//    coupling was wrong. This machine HAS working hardware GL and the freeze
//    still happens with JIT on. Disabling JIT costs real interpreter-only
//    performance, but a permanent full-app freeze is strictly worse than
//    being slower, so JIT stays off UNCONDITIONALLY on Linux until this is
//    root-caused to a specific JSC bytecode pattern and fixed at the source,
//    or a WebKitGTK/JSC version known not to have this bug is confirmed.
//    ZOD_FORCE_JIT=1 is available for someone deliberately investigating this
//    further — never flip the default via that path.

import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'

// Cheap, dependency-free heuristic: a DRI render node means the kernel has a
// GPU driver loaded and bound. Good enough to avoid needlessly nuking JIT on
// every real desktop/laptop, while still catching headless/Xvfb/no-GPU boxes
// (nothing under /dev/dri there). Falls through to `glxinfo` when available
// for a stronger check (handles cases where a render node exists but the
// driver/Mesa stack is actually broken); if glxinfo isn't installed we trust
// the render-node heuristic rather than assume the worst.
function hasWorkingHardwareGL() {
  if (process.env.ZOD_FORCE_SOFTWARE_GL === '1') return false
  if (process.env.ZOD_FORCE_HARDWARE_GL === '1') return true
  try {
    const driDir = '/dev/dri'
    const hasRenderNode =
      existsSync(driDir) && readdirSync(driDir).some((f) => f.startsWith('renderD') || f.startsWith('card'))
    if (!hasRenderNode) return false
  } catch {
    return false
  }
  try {
    const out = execFileSync('glxinfo', ['-B'], {
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    return /direct rendering: Yes/i.test(out)
  } catch {
    // glxinfo missing or failed to run — trust the /dev/dri render-node check
    // above rather than force the slow path on machines that likely have a
    // working GPU but just lack the mesa-utils package.
    return true
  }
}

export function applyLinuxEnv(env = {}) {
  if (process.platform !== 'linux') return env
  const out = { ...env }
  if (!hasWorkingHardwareGL()) {
    out.LIBGL_ALWAYS_SOFTWARE = '1'
    out.WEBKIT_DISABLE_DMABUF_RENDERER = '1'
    out.WEBKIT_FORCE_SOFTWARE_RENDERING = '1'
  }
  // JIT stays off unconditionally — see the block comment above. Not tied to
  // the hardware-GL check.
  if (process.env.ZOD_FORCE_JIT !== '1') {
    out.JSC_useJIT = 'false'
    out.WEBKIT_DISABLE_JIT = '1'
  }
  return out
}
