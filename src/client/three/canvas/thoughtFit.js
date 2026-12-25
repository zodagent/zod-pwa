// Fitting a thought (markdown) into a height without cutting a block in half. Pure: `height(src)` says how tall a text comes out, so this can be tested without drawing.
const split = (src) =>
  String(src)
    .replace(/\r/g, '')
    .trim()
    .split(/\n\s*\n/)

/** The first blocks of `src` that fit in `maxH`: { src, cut } (cut: there is more). A single block taller than maxH is kept whole. */
export function fitHead(src, maxH, height) {
  const blocks = split(src)
  let lo = 1
  let hi = blocks.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (height(blocks.slice(0, mid).join('\n\n')) <= maxH) lo = mid
    else hi = mid - 1
  }
  return { src: blocks.slice(0, lo).join('\n\n'), cut: lo < blocks.length }
}

/** The last blocks of `src` that fit in `maxH` (what is being thought now); a last block that is taller keeps its last lines. */
export function fitTail(src, maxH, height) {
  const blocks = split(src)
  let from = 0
  while (from < blocks.length - 1 && height(blocks.slice(from).join('\n\n')) > maxH) from++
  const last = blocks.slice(from).join('\n\n')
  if (height(last) <= maxH) return last
  const lines = last.split('\n')
  let k = 0
  while (k < lines.length - 1 && height(lines.slice(k).join('\n')) > maxH) k++
  return lines.slice(k).join('\n')
}
