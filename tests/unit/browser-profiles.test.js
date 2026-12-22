import { expect, test } from 'bun:test'
import { helloOf } from '../../src/server/agent/browser-agents.js'
import { labelOf, makeRelay, pick, withProfile } from '../../src/server/agent/browser-profiles.js'

// two Chrome profiles, each with its own socket: what a command goes to, and that commands to different profiles run side by side
function profile(label, instance, tabs) {
  const sent = []
  return {
    sent,
    tabs,
    hello: helloOf({ name: 'Chrome', version: '1.16.0', id: 'ext', instance, label }),
    ws: { send: (m) => sent.push(JSON.parse(m)) },
  }
}
function rig(...cs) {
  const clients = new Set(cs)
  const waiting = new Map()
  let n = 0
  const relay = makeRelay({ clients, waiting, next: () => ++n, agentField: () => ({}), notPaired: 'not paired' })
  // answer what a profile was sent: the tab list, or "done in <label>"
  const answer = (c, reply) => {
    for (const m of c.sent.splice(0)) waiting.get(m.id)?.resolve(reply(m))
  }
  return { clients, relay, answer, waiting }
}
const work = () => profile('Work', 'aaaa1111', [{ id: 11, title: 'Inbox' }])
const home = () => profile('Personal', 'bbbb2222', [{ id: 22, title: 'Bank' }])

test('a profile is called by its label, else by the start of its id', () => {
  expect(labelOf(work().hello)).toBe('Work')
  expect(labelOf(helloOf({ instance: 'cccc3333' }))).toBe('Chrome cccc')
})

test('one profile needs no name; several do, and the error lists them', () => {
  const w = work(),
    h = home()
  expect(pick(new Set([w]), 'open', {}).c).toBe(w)
  expect(pick(new Set([]), 'open', {}).none).toBe(true)
  const r = pick(new Set([w, h]), 'click', {})
  expect(r.error).toContain('2 Chrome profiles')
  expect(r.error).toContain('Work')
  expect(r.error).toContain('Personal')
  expect(pick(new Set([w, h]), 'open', { browser: 'personal' }).c).toBe(h)
  expect(pick(new Set([w, h]), 'open', { browser: '2' }).c).toBe(h)
  expect(pick(new Set([w, h]), 'open', { browser: 'aaaa' }).c).toBe(w)
  expect(pick(new Set([w, h]), 'open', { browser: 'nobody' }).error).toContain('no connected Chrome profile')
  expect(pick(new Set([w, h]), 'tabs', {}).all).toEqual([w, h])
})

test('the tab list asks every profile and marks whose each tab is; a tab id then goes to its owner', async () => {
  const w = work(),
    h = home()
  const { relay, answer } = rig(w, h)
  const tabs = relay('tabs', {})
  answer(w, () => w.tabs)
  answer(h, () => h.tabs)
  expect(await tabs).toEqual([
    { id: 11, title: 'Inbox', browser: 'Work' },
    { id: 22, title: 'Bank', browser: 'Personal' },
  ])
  const shot = relay('snapshot', { tabId: 22 }) // no browser named, but the tab is known to be Personal's
  expect(h.sent).toHaveLength(1)
  expect(w.sent).toHaveLength(0)
  answer(h, () => ({ text: 'bank page' }))
  expect(await shot).toEqual({ text: 'bank page' })
  await expect(relay('click', { x: 1, y: 1 })).rejects.toThrow('2 Chrome profiles')
})

test('commands to two profiles are in flight together: read in one while the other is being filled in', async () => {
  const w = work(),
    h = home()
  const { relay, answer } = rig(w, h)
  const read = relay('snapshot', { browser: 'Work' })
  const fill = relay('type', { browser: 'Personal', text: 'x' })
  expect(w.sent).toHaveLength(1) // both were sent before either was answered
  expect(h.sent).toHaveLength(1)
  expect(w.sent[0].args).toEqual({}) // the profile's name is not part of what the extension is told
  expect(h.sent[0].args).toEqual({ text: 'x' })
  answer(h, () => ({ ok: 'typed' }))
  answer(w, () => ({ page: 'inbox' }))
  expect(await Promise.all([read, fill])).toEqual([{ page: 'inbox' }, { ok: 'typed' }])
})

test('every browser tool takes the optional browser argument', () => {
  const tools = withProfile([
    { name: 'a', parameters: { properties: {} } },
    { name: 'b', parameters: { properties: { tabId: {} } } },
  ])
  for (const t of tools) expect(t.parameters.properties.browser).toBeTruthy()
})
