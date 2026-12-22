// ── The sandbox end of routine_run ───────────────────────────────────────────────────────────────────────────────────────────────
// A worker (so a script that never ends can be killed) holding a vm context (so the script sees only `zod`). Code generation from
// strings is off (no eval, no Function constructor), there is no import callback (no dynamic import), and everything that crosses the
// boundary is a JSON string, with every object the script can touch built INSIDE the context, so no host object or host Function leaks.
// It is defense in depth: the capability kernel's policy decides what a call may do; this only keeps a script from having more powers
// than `zod` (the file system, the network, the process). See script.js for the host side.

import vm from 'node:vm'
import { parentPort } from 'node:worker_threads'
import { receiveJsonLines } from '../core/script-transport.js'
import { callIfFunction } from './script-shape.js'

const send = parentPort
  ? (message) => parentPort.postMessage(message)
  : (message) => process.stdout.write(`${JSON.stringify(message)}\n`)

let seq = 0
const pending = new Map()
const hostCall = (id, argsJson) =>
  new Promise((resolve, reject) => {
    const n = ++seq
    pending.set(n, { resolve, reject })
    send({ type: 'call', n, id, args: argsJson })
  })

// Compiled as source inside the context; the host function itself never crosses the boundary.
function buildZod(call, ids, helpJson) {
  const help = JSON.parse(helpJson)
  const tree = {}
  for (const id of ids) {
    const parts = id.split('.')
    let node = tree
    for (const p of parts.slice(0, -1)) node = node[p] ||= {}
    node[parts.at(-1)] = (args) =>
      call(id, JSON.stringify(args ?? {})).then(
        (s) => (s === undefined ? undefined : JSON.parse(s)),
        (e) => {
          throw new Error(String(e))
        },
      )
  }
  // zod.help(): every real call, grouped by what it is for, so a name is read from the list and never made up
  const WHAT = {
    app: 'Zod itself: screens, settings, notifications, chats, folders, backup, updates',
    web: 'the web',
    browser: "the person's Chrome: tabs, pages, forms",
    terminal: 'commands on this computer',
    computer: 'screen, mouse, keyboard',
    connector: 'connected apps: list, add, switch, remove',
    icm: "the agent's own notes: what was tried and decided",
    routines: 'saved routines: read, save, switch, test',
    mcp: 'tools of connected servers: zod.mcp.<server>.<tool>',
    agent: 'hand a job to a sub-agent',
    zod: 'compose a component (ui) and run a routine',
  }
  // the same job under two names confuses a model: these are listed only as their zod.app.* twin
  const TWIN = {
    'zod.setting': 'app.settings_get',
    'zod.set': 'app.settings_set',
    'zod.show': 'app.show',
    'zod.health': 'app.health',
    'zod.tidy': 'app.tidy',
  }
  const hidden = (i) => i in TWIN
  const shown = ids.filter((i) => !hidden(i))
  const order = ['app', 'files', 'web', 'browser', 'connector', 'routines', 'terminal', 'computer', 'icm', 'zod']
  const families = () =>
    [...new Set(shown.map((i) => i.split('.')[0]))].sort(
      (a, b) => ((order.indexOf(a) + 99) % 99) - ((order.indexOf(b) + 99) % 99),
    )
  Object.defineProperty(tree, 'capabilities', { get: () => tree, enumerable: false })
  const find = (words) => {
    const w = String(words)
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((x) => x.length > 2 && !['the', 'and', 'for', 'you'].includes(x))
    return shown
      .map((i) => ({
        i,
        // a word that is a whole part of the call's name counts three times a word in its description
        n: w.reduce(
          (n, x) => n + (i.split(/[._]/).includes(x) ? 3 : 0) + ((help[i] || '').toLowerCase().includes(x) ? 1 : 0),
          0,
        ),
      }))
      .filter((x) => x.n)
      .sort((x, y) => y.n - x.n)
      .slice(0, 6)
      .map((x) => `zod.${x.i}${help[x.i] || ''}`.slice(0, 200))
  }
  const suggest = (ref) => {
    const hits = find(ref.replace(/^zod\./, '').replace(/[._]/g, ' '))
    return hits.length ? ` Did you mean: ${hits.join(' | ')}` : ' zod.help() lists every call.'
  }
  tree.help = (path) => {
    const key = path == null ? '' : String(path).replace(/^zod\./, '')
    if (!key)
      return `${families()
        .map((f) => {
          const acts = shown.filter((i) => i.startsWith(`${f}.`)).map((i) => i.slice(f.length + 1))
          return `zod.${f}${WHAT[f] ? ` (${WHAT[f]})` : ''}: ${acts.join(', ')}`
        })
        .join('\n')}\nzod.help("family") gives the arguments; zod.help("some words") searches all calls.`
    const k = hidden(key) ? TWIN[key] : key
    const hits = ids.filter((i) => i === k || i.startsWith(`${k}.`))
    if (hits.length) return hits.map((i) => `zod.${i}${help[i]}`).join('\n')
    const found = find(key)
    if (found.length) return `No call is named zod.${key}. Closest:\n${found.join('\n')}`
    throw new Error(`zod.${key} does not exist; zod has: ${families().join(', ')}`)
  }
  const guard = (node, path) =>
    new Proxy(node, {
      get(t, k) {
        if (typeof k === 'symbol' || k === 'then') return undefined
        if (!(k in t))
          throw new Error(
            'zod.' +
              [...path, k].join('.') +
              ' does not exist; zod' +
              (path.length ? `.${path.join('.')}` : '') +
              ' has: ' +
              Object.keys(t).join(', ') +
              '.' +
              suggest(`zod.${[...path, k].join('.')}`),
          )
        return typeof t[k] === 'function' ? t[k] : guard(t[k], [...path, k])
      },
    })
  return guard(tree, [])
}

const receive = async (m) => {
  if (m.type === 'reply') {
    const p = pending.get(m.n)
    pending.delete(m.n)
    if (!p) return
    if (m.error != null) p.reject(String(m.error))
    else p.resolve(m.value) // a JSON string, or undefined
    return
  }
  if (m.type !== 'run') return
  try {
    const ctx = vm.createContext(Object.create(null), { codeGeneration: { strings: false, wasm: false } })
    const zod = vm.runInContext(`(${buildZod})`, ctx)(hostCall, m.ids, m.help)
    // console.log inside a script is kept and handed back with the result (a model that logs expects to see it)
    const logs = []
    const keep = (...a) => {
      if (logs.length < 20)
        logs.push(
          a
            .map((x) => (typeof x === 'string' ? x : JSON.stringify(x)))
            .join(' ')
            .slice(0, 400),
        )
    }
    ctx.console = Object.freeze({ log: keep, info: keep, warn: keep, error: keep })
    const run = vm.runInContext(`(async function (zod, input) { 'use strict'\n${callIfFunction(m.code)}\n})`, ctx, {
      timeout: m.syncMs,
    })
    // the input a calling routine passed, parsed inside the context so no host object reaches the script
    const input = m.input === undefined ? undefined : vm.runInContext('(s) => JSON.parse(s)', ctx)(m.input)
    const value = await run(zod, input)
    send({ type: 'done', logs, value: value === undefined ? undefined : JSON.stringify(value) })
  } catch (e) {
    send({ type: 'done', error: String(e?.message ?? e).slice(0, 600) })
  }
}

if (parentPort) parentPort.on('message', receive)
else
  receiveJsonLines(process.stdin, receive, (e) => send({ type: 'done', error: String(e?.message ?? e).slice(0, 600) }))
