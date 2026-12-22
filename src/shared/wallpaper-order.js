// The wallpaper library's list, the same way the previous version made it: every picture of the public repository not-ayan/storage (under main/),
// in one fixed shuffled order (seeded by the repository's tree id) so a page means the same pictures every time.
export const WALL_TREE = 'https://api.github.com/repos/not-ayan/storage/git/trees/main?recursive=1'
export const WALL_RAW = 'https://raw.githubusercontent.com/not-ayan/storage/main/'
export const WALL_SAMPLE = 'https://wallwidgy.vercel.app/api/wallpapers?count=10'

export function shuffled(list, seed) {
  let s = [...seed].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)
  const rnd = () => {
    s = (s + 0x6d2b79f5) >>> 0
    return (((s ^ (s >>> 15)) * (1 | s)) >>> 0) / 4294967296
  }
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** GitHub's answer for the tree -> the pictures' addresses in library order. */
export function libraryFromTree(tree) {
  const urls = (tree.tree || [])
    .filter((e) => e.type === 'blob' && e.path.startsWith('main/') && /\.(png|jpe?g|webp)$/i.test(e.path))
    .map((e) => WALL_RAW + encodeURI(e.path))
  return shuffled(urls, String(tree.sha || urls.length))
}
