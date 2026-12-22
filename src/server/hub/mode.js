// ── How Zod is running: desktop, web, or both ────────────────────────────────────────────────────────────────
// Zod has one server (local-hub.js) and one UI, but three ways to be launched, chosen with ZOD_MODE:
//
//   desktop  a native window only (the Electrobun app)                                    <- `bun run desktop`
//   web      a browser only, nothing native (src/server/browser-server.js)                <- `bun run web`
//   both     the native window AND the web UI on http://127.0.0.1:<port> (and the LAN with ZOD_WAN=1) <- `bun run both`
//
// Each entrypoint has its own default (the desktop app defaults to `desktop`, the browser server to `web`), so a plain
// `bun run dev` keeps working unchanged; ZOD_MODE only needs to be set to ask for `both` (or to override a default).
const VALID_MODES = ['desktop', 'web', 'both']

export function appMode(fallback = 'desktop') {
  const m = String(process.env.ZOD_MODE || '')
    .trim()
    .toLowerCase()
  return VALID_MODES.includes(m) ? m : fallback
}

// Should this process serve the built SPA over HTTP as well as whatever it does natively?
export const servesWeb = (mode) => mode === 'web' || mode === 'both'
