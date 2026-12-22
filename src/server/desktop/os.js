// Built-in OS tools for the desktop build. These run in the Bun main process
// and are bound into the webview via Electrobun RPC — same process, no HTTP,
// no MCP. Each tool exposes an OpenAI-style function schema.
//
// Self-edit ops (status/read_src/build/test/revert) used to live here,
// shared by an in-chat `self` tool — removed: whatever client is driving
// this app over MCP already has its own shell/file-editing access to this
// exact working directory, so a wrapped copy of `git status`/`bun test`/
// `git checkout` was pure duplication, not a capability the app uniquely
// provided.

/**
 * Primary display work area { x, y, width, height } in logical pixels, for
 * manually "maximizing" the frameless window via setFrame(). Electrobun's
 * native maximize() is unreliable on Linux frameless (GTK) windows, so when a
 * precise geometry is available we drive the bounds ourselves instead.
 *
 * X11: `xdotool getdisplaygeometry`. Wayland: best-effort via wlr-randr /
 * hyprctl; returns null when geometry can't be determined (caller falls back to
 * the framework maximize()).
 */
export async function getScreenWorkArea() {
  if (process.platform === 'win32' || process.platform === 'darwin') return null
  // X11
  try {
    const p = Bun.spawn(['xdotool', 'getdisplaygeometry'], { stdout: 'pipe', stderr: 'ignore' })
    const out = (await new Response(p.stdout).text()).trim()
    const m = out.match(/(\d+)\s+(\d+)/)
    if (m) return { x: 0, y: 0, width: Number(m[1]), height: Number(m[2]) }
  } catch {}
  // Wayland (wlroots)
  try {
    const p = Bun.spawn(['wlr-randr'], { stdout: 'pipe', stderr: 'ignore' })
    const out = await new Response(p.stdout).text()
    const m = out.match(/(\d+)x(\d+)/)
    if (m) return { x: 0, y: 0, width: Number(m[1]), height: Number(m[2]) }
  } catch {}
  return null
}
