// Prints the episode fingerprints of the champion on a seed set, as JSON: run in a separate process by the determinism suite, so that identical output proves the result does
// not depend on anything that lives in a process (module state, hash ordering, the clock).

import { args } from './lib.mjs'
import { fingerprints, loadWorld } from './suites.mjs'

const a = args()
console.log(JSON.stringify(fingerprints(await loadWorld(a.dir), 'learned-1K', a.set, Number(a.n))))
