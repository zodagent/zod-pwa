// The audit that says the experiment uses no language model and no network: a scan of every source file the experiment runs for anything that could reach either, and a run
// of the simulator with those doors trapped. This file holds the patterns it looks for, so it cannot scan itself; it is the one file excluded, it is short, and it contains
// no network code (the trap replaces `fetch` and the like, it never calls them).
import { readFileSync } from 'node:fs'
import { panel } from '../../src/client/runtime/micro/strategy/competitors.js'
import { playEpisode } from '../../src/client/runtime/micro/strategy/run.js'
import { scenario } from '../../src/client/runtime/micro/strategy/scenarios.js'

/** A scan of every source file the experiment runs for anything that could reach a model or the network, and a run with those doors trapped. */
export function audit(roots, excluded = []) {
  const forbidden = [
    /\bfetch\s*\(/,
    /XMLHttpRequest/,
    /new WebSocket/,
    /EventSource/,
    /sendBeacon/,
    /node:(http|https|net|dgram|tls)\b/,
    /\bhttps?:\/\//,
    /Math\.random\s*\(/,
    /process\.env\.[A-Z_]*(KEY|TOKEN|SECRET)/i,
  ]
  const found = []
  let files = 0
  const scan = (f) => {
    files++
    readFileSync(f, 'utf8')
      .split('\n')
      .forEach((l, i) => {
        const t = l.trim()
        if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return
        for (const re of forbidden)
          if (re.test(l) && !/license|docs?\.|research\//i.test(l))
            found.push({ file: f, line: i + 1, text: t.slice(0, 120) })
      })
  }
  for (const f of roots) scan(f)
  const real = {
    fetch: globalThis.fetch,
    WebSocket: globalThis.WebSocket,
    XMLHttpRequest: globalThis.XMLHttpRequest,
    random: Math.random,
  }
  let trapped = 0
  const trap = () => () => {
    trapped++
    throw new Error('the experiment reached for the network or randomness')
  }
  globalThis.fetch = trap()
  globalThis.WebSocket = trap()
  globalThis.XMLHttpRequest = trap()
  Math.random = trap()
  let ran = 0
  try {
    const sd = 3 * 7777 + 2
    for (let l = 1; l <= 8; l++) {
      playEpisode(
        scenario(l, sd, l === 8 ? 'shift' : 'test'),
        sd,
        panel({})
          .find((p) => p.id === 'greedy')
          .make(sd),
      )
      ran++
    }
  } finally {
    Object.assign(globalThis, { fetch: real.fetch, WebSocket: real.WebSocket, XMLHttpRequest: real.XMLHttpRequest })
    Math.random = real.random
  }
  return {
    excluded,
    filesScanned: files,
    forbiddenPatterns: forbidden.map(String),
    findings: found,
    trapTriggered: trapped,
    episodesRunUnderTrap: ran,
  }
}
