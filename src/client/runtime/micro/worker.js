// Runs a study in a Web Worker, so training many micro-policies never blocks the page: post { world, runs, seed, ... }, receive { progress } messages
// and then { done: result } (or { error }). The same study() also runs in bun, which is how the tests and the command-line lab use it.
import { study } from './study.js'

self.onmessage = (e) => {
  try {
    const done = study({ ...e.data, onProgress: (p) => self.postMessage({ progress: p }) })
    self.postMessage({ done })
  } catch (err) {
    self.postMessage({ error: String(err?.message || err) })
  }
}
