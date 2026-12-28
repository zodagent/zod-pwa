// Prints the episode fingerprints of the champion, as JSON: run in a separate process by the determinism suite.
import { args } from './lib.mjs'
import { fingerprints, loadWorld } from './suites.mjs'

const a = args()
const world = loadWorld(a.dir)
console.log(JSON.stringify(fingerprints(world, world.championId, a.set, Number(a.n))))
