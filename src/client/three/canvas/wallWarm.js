// ── One picture, downloaded, decoded and blurred once ───────────────────────────────────────────────────────────────────────────────
// `prepare(url)` loads a picture once and remembers it (a second click on the same one is instant, and a queued one is not loaded twice);
// `keepOnly(url)` forgets every other, so only the one on screen is held.
export function makeWarm({ fetchWallBitmap, blurFrom }) {
  const prepared = new Map()
  function prepare(url) {
    let p = prepared.get(url)
    if (!p) {
      p = fetchWallBitmap(url).then((bmp) => ({ bmp, bl: blurFrom(bmp) }))
      p.catch(() => prepared.delete(url)) // a failed one is tried again next time
      prepared.set(url, p)
    }
    return p
  }
  const keepOnly = (url) => {
    for (const u of [...prepared.keys()]) if (u !== url) prepared.delete(u)
  }
  return { prepare, keepOnly }
}
