// Rebuilds src/client/assets/wallpapers/library.json: the list of the wallpaper pictures the app offers (the public repository not-ayan/storage,
// about 1,900 files), in one fixed shuffled order so a page means the same pictures every time. The app shows them straight from GitHub
// (previews through the wsrv.nl image proxy); nothing is stored here but the list.
//   bun run wallpapers            (GITHUB_TOKEN raises GitHub's anonymous limit of a few calls an hour)
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { libraryFromTree, WALL_TREE } from '../src/shared/wallpaper-order.js'
import { ROOT } from './lib/paths.js'

const headers = {
  'user-agent': 'zod-pwa',
  ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
}
const r = await fetch(WALL_TREE, { headers })
if (!r.ok) throw new Error(`the list answered ${r.status}`)
const j = await r.json()
const urls = libraryFromTree(j)
if (urls.length < 100) throw new Error(`only ${urls.length} pictures found`)
const out = join(ROOT, 'src/client/assets/wallpapers/library.json')
writeFileSync(out, `${JSON.stringify({ at: Date.now(), items: urls })}\n`)
console.log(`${urls.length} pictures -> ${out}`)
