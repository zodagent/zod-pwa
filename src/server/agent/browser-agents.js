// ── Who is asking the browser: every chat is an agent, and an old extension is told once ───────────────────────────────────────────────────
// Every chat is its own agent in the browser: the extension gives each its own window and current tab (extension/chrome/background.js), so several
// chats work in the same Chrome at once without taking each other's tabs or the person's focus. The engine host runs each chat inside
// agentScope.run(chatId, ...); a browser command sent anywhere below it carries that name.
import { AsyncLocalStorage } from 'node:async_hooks'
import { say } from '../core/feedback.js'
import { ensureExtensionFolder } from './browser-ext.js'
import { EXTENSION_VERSION } from './extension-pack.js'

export const agentScope = new AsyncLocalStorage()
/** The field a command carries for the chat that sent it ({} outside any chat). */
export const agentField = () => (agentScope.getStore() ? { agent: agentScope.getStore() } : {})

export const newer = (a, b) => {
  const x = String(a).split('.').map(Number),
    y = String(b).split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0)
  return false
}

/** What the extension said about itself in its hello: its name, version and id (each installed copy has its own). */
export const helloOf = (m) => ({
  name: String(m.name || 'Chrome').slice(0, 40),
  version: String(m.version || '').slice(0, 20),
  id: String(m.id || '').slice(0, 40),
  instance: String(m.instance || '').slice(0, 40), // this Chrome profile's own id and the name the person gave it
  label: String(m.label || '').slice(0, 40),
  at: Date.now(),
})
const seen = new Map() // extension id -> the version it last said
const told = new Set()
const dupTold = new Set()
/**
 * Two copies of the extension in one Chrome (each has its own id) both connect, and the older one is what the warning below reports. Say so once, with
 * the versions and ids, so the person removes the one that is not needed.
 */
export function noteDuplicates(hellos) {
  const byId = new Map()
  for (const h of hellos) if (h?.id && !byId.has(h.id)) byId.set(h.id, h.version)
  if (byId.size < 2) return
  const key = [...byId.keys()].sort().join('|')
  if (dupTold.has(key)) return
  dupTold.add(key)
  say('Two copies of the Zod Browser extension are loaded in Chrome', 'warning', {
    detail: `${[...byId].map(([id, v]) => `${id} (${v})`).join(' and ')}. Open chrome://extensions and remove the one you do not use; one is enough.`,
  })
}

/** The welcome for a client that just said hello (`c.hello.version` is the extension it runs): it carries the version this app has, and notes an older one. */
export function welcome(c) {
  // an extension loaded from the app's own folder only gets newer files when the app has written them: that is done now, the moment an older one says hello
  // (it used to be done only when a page asked for the setup, so a folder could stay versions behind for ever)
  if (c.hello.version && newer(EXTENSION_VERSION, c.hello.version)) {
    try {
      ensureExtensionFolder()
    } catch {
      /* the folder cannot be written: the note to the person says what to do */
    }
  }
  if (c.hello.id) seen.set(c.hello.id, c.hello.version)
  noteDuplicates([...seen].map(([id, version]) => ({ id, version })))
  noteOldExtension(c.hello.version, () => c.hello?.version, 20_000, c.hello.id)
  return JSON.stringify({ type: 'welcome', server: 'zod', extension: EXTENSION_VERSION })
}
/**
 * The app keeps the extension's folder current on every update, and an extension that sees a newer version offered reloads itself and picks it up.
 * One that still reports an older version after a while is told to the person once, with what to press. `now()` is the version it reports now.
 */
export function noteOldExtension(version, now, wait = 20_000, id = '') {
  const key = `${id}|${version}`
  if (!version || !newer(EXTENSION_VERSION, version) || told.has(key)) return
  told.add(key)
  setTimeout(() => {
    const v = now()
    if (v && newer(EXTENSION_VERSION, v))
      say(`The Zod Browser extension in Chrome is ${v}; this Zod carries ${EXTENSION_VERSION}`, 'warning', {
        detail: `Open chrome://extensions${id ? ` and find the extension with the id ${id}` : ''}, then press the reload arrow on Zod Browser to use the newer one. If the folder it was loaded from is old, remove it and load ${'~/.zodagent/browser-extension/zod-browser'} instead.`,
      })
  }, wait).unref?.()
}
