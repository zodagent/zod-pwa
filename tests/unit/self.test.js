import { expect, test } from 'bun:test'
import { riskOf } from '../../src/client/runtime/browser-hub/agent-tools.js'
import { createChats } from '../../src/client/runtime/browser-hub/chats.js'
import { createLibrary } from '../../src/client/runtime/browser-hub/library.js'
import { createNotifications } from '../../src/client/runtime/browser-hub/notifications.js'
import { createSelf } from '../../src/client/runtime/browser-hub/self.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'
import { createZodTools, ZOD_TOOLS } from '../../src/client/runtime/browser-hub/zod-tools.js'
import { checkSetting, loosens, SETTING_KEYS } from '../../src/shared/settings-keys.js'

function world(settings = {}, extras = {}) {
  const files = createFileStore(memoryAdapter())
  const events = []
  const emit = (_r, e) => events.push(e)
  let cur = { ...settings }
  const started = []
  const chats = createChats({ files, emit, complete: async () => 'a short summary' })
  const library = createLibrary({
    files,
    link: { paired: () => false, call: async () => ({ ok: false }) },
    getSettings: () => cur,
  })
  const self = createSelf({
    providerModels: async () => ({ ok: true, models: ['openrouter/free', 'anthropic/claude-x', 'meta/llama-free'] }),
    wallpapers: async () => ['https://x/forest/a.jpg', 'https://x/forest/b.jpg', 'https://x/city/c.jpg'],
    getSettings: () => cur,
    setSettings: async (p) => {
      cur = { ...cur, ...p }
    },
    chats,
    library,
    runner: () => ({ start: (...a) => started.push(a) }),
    emit,
    ...extras,
  })
  const tool = createZodTools({ files })
  const call = (name, args, ctx = {}) => tool(name, args, { self, chatId: 'me', confirm: async () => true, ...ctx })
  return { files, events, call, chats, started, now: () => cur, emit }
}

test('settings: read them, change one by name, refuse what is not a setting', async () => {
  const w = world()
  const all = JSON.parse((await w.call('zod_settings', { op: 'get' }))[1])
  expect(all.map((s) => s.key)).toContain('appearance')
  expect(all.map((s) => s.key)).not.toContain('llmApiKey') // keys are never shown or set
  expect((await w.call('zod_settings', { op: 'set', key: 'appearance', value: 'dark' }))[0]).toBe(true)
  expect(w.now()).toMatchObject({ appearance: 'dark', colorTheme: 'default' })
  expect((await w.call('zod_settings', { op: 'set', key: 'llmApiKey', value: 'x' }))[0]).toBe(false)
  expect((await w.call('zod_settings', { op: 'set', key: 'codeFont', value: 99 }))[0]).toBe(false)
  expect(checkSetting('sound', 'off')).toEqual({ value: false })
})

test("a change that lets the agent do more is the person's to allow", async () => {
  const w = world()
  expect(loosens('yolo', true)).toBe(true)
  expect(loosens('permAsk', 'deny')).toBe(false)
  expect(
    (await w.call('zod_settings', { op: 'set', key: 'yolo', value: true }, { confirm: async () => false }))[0],
  ).toBe(false)
  expect(w.now().yolo).toBeUndefined()
  expect((await w.call('zod_settings', { op: 'set', key: 'yolo', value: true }))[0]).toBe(true)
  expect(w.now().yolo).toBe(true)
})

test('chats: make one (and start it), rename, move, compact, delete; not the one it is in', async () => {
  const w = world()
  const made = await w.call('chat_manage', {
    op: 'new',
    title: 'Taxes',
    task: 'sort my receipts',
    folder: '/home/me/Docs',
  })
  expect(made[0]).toBe(true)
  const [{ id, folder }] = await w.chats.list()
  expect(folder).toBe('/home/me/Docs')
  expect(w.started[0][1]).toBe('sort my receipts')
  expect((await w.call('chat_manage', { op: 'rename', id, title: 'Receipts' }))[0]).toBe(true)
  expect((await w.chats.list())[0].title).toBe('Receipts')
  expect((await w.call('chat_manage', { op: 'move', id, folder: '' }))[0]).toBe(true)
  expect(w.events.some((e) => e.action === 'move_chat')).toBe(true)
  expect((await w.call('chat_manage', { op: 'compact', id }))[0]).toBe(false) // too short to compact
  expect((await w.call('chat_manage', { op: 'delete', id }, { chatId: id }))[0]).toBe(false)
  expect((await w.call('chat_manage', { op: 'delete', id }))[0]).toBe(true)
  expect(await w.chats.list()).toEqual([])
  expect(w.events.at(-1).patch.chats).toEqual([])
})

test('skills and agents: make, read, change, remove', async () => {
  const w = world()
  expect(
    (
      await w.call('library_manage', {
        op: 'save',
        kind: 'skill',
        name: 'standup',
        description: 'Daily notes',
        body: 'Write three bullets.',
      })
    )[0],
  ).toBe(true)
  expect(
    (
      await w.call('library_manage', {
        op: 'save',
        kind: 'agent',
        name: 'scout',
        description: 'Looks',
        tools: 'web_search, web_fetch',
        body: 'Find things.',
      })
    )[0],
  ).toBe(true)
  const agents = JSON.parse((await w.call('library_manage', { op: 'list', kind: 'agent' }))[1])
  expect(agents.find((a) => a.name === 'scout').tools).toEqual(['web_search', 'web_fetch'])
  expect((await w.call('library_manage', { op: 'save', kind: 'skill', name: 'Bad Name', body: 'x' }))[0]).toBe(false)
  expect((await w.call('library_manage', { op: 'remove', kind: 'skill', name: 'standup' }))[0]).toBe(true)
  expect((await w.call('library_manage', { op: 'remove', kind: 'skill', name: 'standup' }))[0]).toBe(false)
})

test('looking is safe, changing asks, and every tool is built from the settings list', () => {
  expect(riskOf('zod_settings', { op: 'get' })).toBe('safe')
  expect(riskOf('zod_settings', { op: 'set' })).toBe('change')
  expect(riskOf('chat_manage', { op: 'list' })).toBe('safe')
  expect(riskOf('chat_manage', { op: 'delete' })).toBe('change')
  expect(riskOf('library_manage', { op: 'save' })).toBe('change')
  expect(riskOf('zod_open')).toBe('safe')
  const keys = ZOD_TOOLS.find((t) => t.function.name === 'zod_settings').function.parameters.properties.key.enum
  expect(keys).toEqual(Object.keys(SETTING_KEYS))
})

import { createBrowserHub } from '../../src/client/runtime/browser-hub/index.js'

test("the window's own chat delete, rename and clear reach the files (they went nowhere before)", async () => {
  const files = createFileStore(memoryAdapter())
  const hub = createBrowserHub({ files, fetchImpl: async () => new Response('x') })
  const events = []
  hub.sockets.add({ deliver: (d) => events.push(JSON.parse(d).event) })
  const post = (p, b) => hub.handle('POST', p, '', JSON.stringify(b))
  await files.write('chats/c9.md', '# Nine\n\n- id: c9\n- kind: direct\n')
  expect((await hub.handle('GET', '/flow/zod/chats', '', '')).json.chats.map((c) => c.id)).toContain('c9')
  expect((await post('/flow/zod/chats', { op: 'rename', id: 'c9', title: 'Ninth' })).json.ok).toBe(true)
  expect((await hub.handle('GET', '/flow/zod/chats', '', '')).json.chats.find((c) => c.id === 'c9').title).toBe('Ninth')
  expect((await post('/flow/zod/chats', { op: 'delete', id: 'c9' })).json.ok).toBe(true)
  expect(await files.read('chats/c9.md')).toBe(null)
  expect(events.at(-1).patch.chats.some((c) => c.id === 'c9')).toBe(false)
  expect((await hub.handle('POST', '/flow/zod/ui', '', JSON.stringify({ view: 'chat' }))).json.ok).toBe(true)
  expect((await hub.handle('GET', '/flow/llm/window', '', '')).json.window).toBeGreaterThan(0)
})

test('models: what the provider offers, filtered; wallpapers: a word finds them and one can be set', async () => {
  const w = world()
  expect((await w.call('models_list', { query: 'free' }))[1]).toContain('2 of 3 models match "free"')
  const [, list] = await w.call('wallpaper_manage', { op: 'list', query: 'forest', count: 5 })
  expect(list.match(/!\[wallpaper/g)).toHaveLength(2)
  expect(list).not.toContain('city')
  expect((await w.call('wallpaper_manage', { op: 'set', url: 'not an address' }))[0]).toBe(false)
  expect((await w.call('wallpaper_manage', { op: 'set', url: 'https://x/forest/a.jpg' }))[0]).toBe(true)
  expect(w.events.at(-1)).toMatchObject({ action: 'set_wallpaper', params: { url: 'https://x/forest/a.jpg' } })
})

test('a setting nobody set shows its default, and reset puts it back (the live test could not restore an unset code font)', async () => {
  const w = world()
  const got = JSON.parse((await w.call('zod_settings', { op: 'get', key: 'codeFont' }))[1])
  expect(got.value).toBe(13)
  await w.call('zod_settings', { op: 'set', key: 'codeFont', value: 15 })
  expect(w.now().codeFont).toBe(15)
  expect((await w.call('zod_settings', { op: 'reset', key: 'codeFont' }))[0]).toBe(true)
  expect(w.now().codeFont).toBe(13)
  expect((await w.call('zod_settings', { op: 'reset', key: 'llmApiKey' }))[0]).toBe(false)
})

test('a chat that is still answering is stopped before it is deleted', async () => {
  const stopped = []
  const files = createFileStore(memoryAdapter())
  const chats = createChats({ files, emit: () => {}, complete: async () => '', stop: async (id) => stopped.push(id) })
  const { id } = await chats.create({ title: 'running' })
  expect((await chats.remove(id)).ok).toBe(true)
  expect(stopped).toEqual([id])
})

test('the bell: the model can list, mark, dismiss and clear notifications (clearing is asked first)', async () => {
  const files = createFileStore(memoryAdapter())
  const events = []
  const notes = createNotifications({ files, emit: (_r, e) => events.push(e), getSettings: () => ({ notify: false }) })
  const a = (await notes.add({ title: 'Build finished', tone: 'success' })).item
  await notes.add({ title: 'Routine failed', body: 'timeout', tone: 'error' })
  const w = world({}, { notes })
  const [, all] = await w.call('notifications_manage', { op: 'list' })
  expect(all).toContain('2 in all, 2 unread')
  expect(all).toContain('Routine failed — timeout')
  expect((await w.call('notifications_manage', { op: 'read' }))[0]).toBe(false) // needs an id
  expect((await w.call('notifications_manage', { op: 'read', id: a.id }))[0]).toBe(true)
  expect((await w.call('notifications_manage', { op: 'list', unread: true }))[1]).toContain('1 unread')
  expect((await w.call('notifications_manage', { op: 'readAll' }))[1]).toBe('all marked as read')
  expect((await w.call('notifications_manage', { op: 'dismiss', id: a.id }))[0]).toBe(true)
  expect((await notes.read()).length).toBe(1)
  expect((await w.call('notifications_manage', { op: 'clear' }, { confirm: async () => false }))[0]).toBe(false)
  expect((await notes.read()).length).toBe(1)
  expect((await w.call('notifications_manage', { op: 'clear' }))[1]).toBe('cleared 1 notifications')
  expect((await notes.read()).length).toBe(0)
  expect(events.at(-1).patch.notifications.items).toEqual([]) // the window is told
  expect(riskOf('notifications_manage', { op: 'list' })).toBe('safe')
  expect(riskOf('notifications_manage', { op: 'clear' })).toBe('change')
})

test('updates: status and check say where it stands; installing is asked first', async () => {
  let state = 'idle'
  let applied = 0
  const updater = {
    status: () => ({ state, current: '4.1.0', info: state === 'available' ? { version: '4.2.0' } : null, error: null }),
    check: async () => {
      state = 'available'
    },
    available: () => state === 'available',
    apply: async () => {
      applied++
    },
  }
  const w = world({}, { updater })
  expect((await w.call('update_manage', { op: 'status' }))[1]).toBe('up to date: running v4.1.0')
  expect((await w.call('update_manage', { op: 'apply' }))[0]).toBe(false) // nothing to install yet
  expect((await w.call('update_manage', { op: 'check' }))[1]).toContain('v4.2.0')
  expect((await w.call('update_manage', { op: 'apply' }, { confirm: async () => false }))[0]).toBe(false)
  expect(applied).toBe(0)
  expect((await w.call('update_manage', { op: 'apply' }))[0]).toBe(true)
  expect(applied).toBe(1)
  expect(riskOf('update_manage', { op: 'check' })).toBe('safe')
  expect(riskOf('update_manage', { op: 'apply' })).toBe('change')
  expect(ZOD_TOOLS.map((t) => t.function.name)).toEqual(
    expect.arrayContaining(['notifications_manage', 'update_manage']),
  )
})

test('chats: no id, "null" or "this" mean the chat the person is in; a missing title is asked for, not set to "null"', async () => {
  const w = world()
  const { id } = await w.chats.create({ title: 'hello' })
  const titleOf = async () => (await w.chats.list()).find((c) => c.id === id).title
  expect((await w.call('chat_manage', { op: 'rename', id: null, title: 'Specs' }, { chatId: id }))[0]).toBe(true)
  expect(await titleOf()).toBe('Specs')
  expect((await w.call('chat_manage', { op: 'rename', id: 'null', title: 'Processes' }, { chatId: id }))[0]).toBe(true)
  expect(await titleOf()).toBe('Processes')
  const bad = await w.call('chat_manage', { op: 'rename', id, title: 'null' }, { chatId: id })
  expect(bad[0]).toBe(false)
  expect(bad[1]).toContain('what should the chat be called')
  expect(await titleOf()).toBe('Processes')
  expect((await w.call('chat_manage', { op: 'delete', id: 'this' }, { chatId: id }))[0]).toBe(false) // never the chat it is in
})

test('a new chat opens in the window, and "open that chat" later finds it', async () => {
  const w = world({ workFolder: '~/Documents' })
  const made = await w.call('chat_manage', { op: 'new', folder: '/home/rana/Downloads', task: 'list its files' })
  expect(made[0]).toBe(true)
  const newId = made[1].match(/made chat (\S+)/)[1]
  expect(made[1]).toContain('/home/rana/Downloads')
  expect(w.started[0][2]).toEqual({ folder: '/home/rana/Downloads' })
  w.events.length = 0
  expect((await w.call('zod_open', { chat: null }))[0]).toBe(true) // a later run: nothing said, the chat just made
  expect(w.events.at(-1)).toMatchObject({ action: 'open_run', params: { runId: newId } })
  w.events.length = 0
  await w.call('zod_open', { chat: 'null' })
  expect(w.events.at(-1).params.runId).toBe(newId)
})

test('moving the chat it is in asks first and widens the folder for the rest of the run', async () => {
  const w = world()
  const { id } = await w.chats.create({ title: 'x', folder: '~/Documents' })
  const st = { settings: { workFolder: '~/Documents' } }
  const asked = []
  const ctx = {
    chatId: id,
    st,
    confirm: async (t) => {
      asked.push(t)
      return false
    },
  }
  expect((await w.call('chat_manage', { op: 'move', folder: '~/Downloads' }, ctx))[0]).toBe(false)
  expect(st.settings.workFolder).toBe('~/Documents')
  expect(asked[0]).toContain('~/Downloads')
  expect(
    (await w.call('chat_manage', { op: 'move', folder: '~/Downloads' }, { ...ctx, confirm: async () => true }))[0],
  ).toBe(true)
  expect(st.settings.workFolder).toBe('~/Downloads')
})

test('a folder said in words ("downloads", "my Downloads folder") is its place under home', async () => {
  const { placeOf } = await import('../../src/client/runtime/browser-hub/self.js')
  for (const s of ['downloads', 'Downloads', 'my Downloads folder', 'the system downloads', '~/Downloads'])
    expect(placeOf(s)).toBe('~/Downloads')
  expect(placeOf('home')).toBe('~')
  expect(placeOf('/home/rana/Downloads')).toBe('/home/rana/Downloads')
  expect(placeOf('~/projects/zod')).toBe('~/projects/zod')
  expect(placeOf('null')).toBe('')
  const w = world()
  const made = await w.call('chat_manage', { op: 'new', folder: 'downloads', task: 'list it' })
  expect(made[1]).toContain('in ~/Downloads')
  expect(w.started[0][2]).toEqual({ folder: '~/Downloads' })
})

test('connectors: list what is on offer, connect from the catalog, never ask for a secret in the chat', async () => {
  const calls = []
  const connectors = {
    list: async () => ({ ok: true, servers: [{ id: 'fs', status: 'connected' }] }),
    catalog: async () => ({ ok: true, mcp: [{ id: 'github', name: 'GitHub' }] }),
    op: async (id, act, body) => {
      calls.push([id, act, body])
      return id === 'github' ? { ok: false, error: 'GITHUB_TOKEN is missing' } : { ok: true }
    },
  }
  const w = world({}, { connectors })
  const listed = await w.call('connectors_manage', { op: 'list' })
  expect(listed[1]).toContain('fs (connected)')
  expect(listed[1]).toContain('github = GitHub')
  const bad = await w.call('connectors_manage', { op: 'connect', id: 'github' })
  expect(bad[0]).toBe(false)
  expect(bad[1]).toContain('never to paste it in the chat')
  const custom = await w.call('connectors_manage', {
    op: 'connect',
    name: 'tools',
    command: 'npx',
    args: '-y some-server',
  })
  expect(custom[0]).toBe(true)
  expect(calls.at(-1)).toEqual(['tools', 'connect', { name: 'tools', command: 'npx', args: ['-y', 'some-server'] }])
  expect((await w.call('connectors_manage', { op: 'connect', id: null }))[0]).toBe(false)
  expect(riskOf('connectors_manage', { op: 'list' })).toBe('safe')
  expect(riskOf('connectors_manage', { op: 'connect' })).toBe('change')
})
