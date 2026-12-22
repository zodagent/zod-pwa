// Globals the shell puts on `window` (the desktop bridge, Alpine, helpers set up in bootstrap.js).
interface Window {
  // biome-ignore lint/suspicious/noExplicitAny: the shell adds many untyped helpers
  [key: string]: any
}
