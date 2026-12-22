// What a person does in the window and the agent can now do too: start a chat, write in a chat, choose the working folder (only among the folders the
// person added), look for an update and fetch it (asking). The hub and the updater are stand-ins here: no model runs and nothing is downloaded.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { scopeData } from './fixtures/scope-data.js'

const root = mkdtempSync(join(tmpdir(), 'zod-app-do-'))
const scope = scopeData(root)
const { createRegistry } = await import('../../src/shared/capability/kernel.js')
const { createZod } = await import('../../src/zod/index.js')
const { capabilitiesFromRegistry } = await import('../../src/zod/registry.js')
const { registerAppCapabilities } = await import('../../src/server/schedules/app-capabilities.js')
const { appSettings } = await import('../../src/server/core/settings.js')
const { setHub } = await import('../../src/server/hub/host.js')
const { bindUpdater } = await import('../../src/server/desktop/update-bridge.js')
const { getRun, removeAllRuns } = await import('../../src/server/chat/chat-files.js')
const { write } = await import('../../src/server/core/workspace.js')
const { personOnly, PERSON_ONLY_SETTINGS } = await import('../../src/shared/person-only.js')
scope.loaded()
beforeAll(scope.enter)
afterAll(() => {
  setHub(null)
  bindUpdater(null)
  scope.leave()
})

const app = (yes = true) => {
  const reg = createRegistry()
  registerAppCapabilities(reg)
  return createZod({
    capabilities: capabilitiesFromRegistry(reg, { source: 'routine', ...(yes ? { ask: () => true } : {}) }),
  }).capabilities.app
}

const fakeHub = (over = {}) => {
  const started = []
  const hub = {
    started,
    startChat: async (params, authority) => {
      started.push({ params, authority })
      return { ok: true, runId: params.runId }
    },
    isChatActive: () => false,
    broadcastChat: () => {},
    ...over,
  }
  setHub(hub)
  return hub
}

describe('zod.app chats', () => {
  test('a new chat is made and its first message starts a run, like the composer does', async () => {
    removeAllRuns()
    const hub = fakeHub()
    const r = await app().chat_new({ message: 'Plan my week', title: 'Week' })
    expect(r).toMatchObject({ title: 'Week', started: true })
    expect(getRun(r.chat)?.title).toBe('Week')
    expect(hub.started).toHaveLength(1)
    expect(hub.started[0].params).toMatchObject({ runId: r.chat, prompt: 'Plan my week', mode: 'chat' })
    expect(hub.started[0].authority.source).toBe('agent') // never more than the sender had; nothing known here, so an agent with nobody to ask
    expect(hub.started[0].authority.attended).toBe(false)
  })

  test('a message needs words, and a chat needs the running app', async () => {
    fakeHub()
    await expect(app().chat_new({ message: '   ' })).rejects.toThrow(/message/)
    setHub(null)
    await expect(app().chat_new({ message: 'hi' })).rejects.toThrow(/running app/)
  })

  test('a message goes to a chat that exists, and not to one that is answering or missing', async () => {
    removeAllRuns()
    fakeHub()
    const { chat } = await app().chat_new({ message: 'first' })
    const hub = fakeHub()
    expect(await app().chat_send({ id: chat, message: 'second' })).toEqual({ chat, sent: true })
    expect(hub.started[0].params).toMatchObject({ runId: chat, prompt: 'second' })
    await expect(app().chat_send({ id: 'nobody', message: 'x' })).rejects.toThrow(/no chat nobody/)
    fakeHub({ isChatActive: () => true })
    await expect(app().chat_send({ id: chat, message: 'x' })).rejects.toThrow(/answering now/)
  })

  test('starting a run asks the person (it is exec), so a routine nobody allowed is refused', async () => {
    fakeHub()
    await expect(app(false).chat_new({ message: 'hi' })).rejects.toThrow(/needs approval/)
    await expect(app(false).chat_send({ id: 'x', message: 'hi' })).rejects.toThrow(/needs approval/)
  })
})

describe('zod.app folder_use', () => {
  const dir = join(root, 'work')
  const other = join(root, 'elsewhere')
  beforeAll(() => {
    mkdirSync(dir, { recursive: true })
    mkdirSync(other, { recursive: true })
    write('projects.json', JSON.stringify({ projects: [{ id: 'p1', name: 'work', folder: dir }] }))
  })

  test('the agent moves between the folders the person added, by path, id or name, and not to any other', async () => {
    const a = app()
    expect(await a.folder_use({ folder: 'work' })).toMatchObject({ folder: dir, name: 'work' })
    expect(appSettings().workFolder).toBe(dir)
    await a.folder_use({ folder: 'p1' })
    await a.folder_use({ folder: `${dir}/` })
    await expect(a.folder_use({ folder: other })).rejects.toThrow(/not one the person added/)
    await expect(a.folder_use({ folder: '/' })).rejects.toThrow(/not one the person added/)
    expect(appSettings().workFolder).toBe(dir)
  })

  test('the generic settings door cannot move the working folder: it is on the person-only list now', async () => {
    expect(PERSON_ONLY_SETTINGS.has('workFolder')).toBe(true)
    await expect(app().settings_set({ key: 'workFolder', value: '/' })).rejects.toThrow(/person only/)
    expect(personOnly('app.folder_use', {})).toBe(false) // choosing among the person's own folders is not widening anything
  })

  test('without an allow nothing changes', async () => {
    await expect(app(false).folder_use({ folder: 'work' })).rejects.toThrow(/needs approval/)
  })
})

describe('zod.app update', () => {
  const fakeUpdater = (state = 'available') => {
    const calls = []
    const status = { state, info: { version: '9.9.9' } }
    bindUpdater({
      check: async () => ({ available: state === 'available', version: '9.9.9', notes: 'faster' }),
      apply: async (o) => {
        calls.push(o)
        status.state = 'updated'
      },
      getVersion: () => '3.3.14',
      getStatus: () => status,
    })
    return calls
  }

  test('checking reports the version and what is new, and downloads nothing', async () => {
    const calls = fakeUpdater()
    expect(await app().update_check()).toMatchObject({
      current: '3.3.14',
      available: true,
      version: '9.9.9',
      notes: 'faster',
    })
    expect(calls).toEqual([])
  })

  test('installing asks first, downloads without restarting, and says so when there is nothing to fetch', async () => {
    const calls = fakeUpdater()
    await expect(app(false).update_install()).rejects.toThrow(/needs approval/)
    expect(calls).toEqual([])
    expect(await app().update_install()).toMatchObject({ state: 'updated', version: '9.9.9' })
    expect(calls).toEqual([{ restart: false }])
    fakeUpdater('idle')
    expect((await app().update_install()).error).toMatch(/no update/)
  })

  test('with no updater (not inside the app) both say so plainly', async () => {
    bindUpdater(null)
    expect((await app().update_check()).error).toMatch(/no updater/)
    expect((await app().update_install()).error).toMatch(/no updater/)
  })
})
