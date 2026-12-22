// ── Built files: how they are cached and compressed ─────────────────────────────────────────────────────────────────────────
// A built file with its content hash in the name (assets/index-<hash>.js|css) never changes, so the browser keeps it for good; every other
// file is read fresh. Text files are sent gzipped to a client that accepts it, compressed once per file version.
const GZIPPED = new Map()
async function gzipped(path, file) {
  const key = `${path}:${file.size}:${file.lastModified}`
  let z = GZIPPED.get(key)
  if (!z) {
    z = Bun.gzipSync(new Uint8Array(await file.arrayBuffer()))
    for (const k of GZIPPED.keys()) if (k.startsWith(`${path}:`)) GZIPPED.delete(k)
    GZIPPED.set(key, z)
  }
  return z
}

/** The Response for a built file: `path` on disk, `safePath` its URL path, `ext` its extension, `ct` its content type. */
export async function staticResponse(req, { path, safePath, ext, ct }) {
  const file = Bun.file(path)
  const hashed = /^\/assets\/.+-[a-z0-9]{8}\.(?:js|css)$/.test(safePath)
  const headers = { 'content-type': ct, 'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-store' }
  const gz =
    /^(?:html|js|css|json|svg)$/.test(ext) &&
    file.size > 2048 &&
    /\bgzip\b/.test(req.headers.get('accept-encoding') || '')
  if (!gz) return new Response(file, { status: 200, headers })
  return new Response(await gzipped(path, file), {
    status: 200,
    headers: { ...headers, 'content-encoding': 'gzip', vary: 'accept-encoding' },
  })
}
