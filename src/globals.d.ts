// Globals the shell puts on `window` (the desktop bridge, Alpine, helpers set up in bootstrap.js).
interface Window {
  // biome-ignore lint/suspicious/noExplicitAny: the shell adds many untyped helpers
  [key: string]: any
}

// three.js is loaded from the vendored copy through the page's import map, so it has no package here: it is typed as untyped.
declare module 'three'
