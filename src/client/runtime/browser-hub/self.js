// What the agent does to Zod itself: read and change settings, make, rename, move and delete chats, make and remove skills and agents, open a page. Each handler
// takes (args, ctx) and answers [ok, words]. ctx: { confirm(text) -> Promise<boolean>, chatId, ui(action, params) }.
import { checkSetting, defaultOf, loosens, SETTING_KEYS } from '../../../shared/settings-keys.js'

import { isGap } from './arg-gaps.js'
import { previewOf } from './wallpapers.js'

const HOME_DIRS = {
  downloads: 'Downloads',
  documents: 'Documents',
  desktop: 'Desktop',
  pictures: 'Pictures',
  music: 'Music',
  videos: 'Videos',
  home: '',
}

/** A folder as the person says it ("downloads", "my Downloads folder", "the system downloads") becomes its place under home (~/Downloads); a path stays as it is. */
export function placeOf(given) {
  const g = String(given ?? '')
    .trim()
    .replace(/^["']|["']$/g, '')
  if (!g || isGap(g)) return ''
  const k = g
    .toLowerCase()
    .replace(/^(my|the|system'?s?|this computer'?s?)\s+/g, '')
    .replace(/^(my|the|system'?s?)\s+/g, '')
    .replace(/\s+folder$/, '')
    .replace(/^~\/?/, '')
  return k in HOME_DIRS && !/[\\/]/.test(k) ? `~/${HOME_DIRS[k]}`.replace(/\/$/, '') : g
}

const words = (v) =>
  Array.isArray(v)
    ? v.map(String)
    : String(v || '')
        .split(/\s+/)
        .filter(Boolean)

/** What is connected and what is on offer, as one text. */
async function listConnectors(connectors) {
  const [have, cat] = await Promise.all([connectors.list(), connectors.catalog()])
  const mine = have.servers.map((c) => `${c.id || c.name} (${c.status || 'known'})`)
  const offer = cat.mcp.map((c) => `${c.id}${c.name && c.name !== c.id ? ` = ${c.name}` : ''}`)
  return [
    have.ok,
    `Connected: ${mine.join(', ') || 'none'}.\nOn offer (use the id to connect): ${offer.join(', ') || 'none listed'}.`,
  ]
}

/** The body of a connect: only a new, custom connector has one (name, the command that starts it, its arguments and secrets). */
function connectBody({ name, command, args, env }, key) {
  if (!command) return {}
  return {
    name: String(name || key),
    command: String(command),
    args: words(args),
    ...(env && typeof env === 'object' ? { env } : {}),
  }
}

/** What the daemon said, in words: a secret that is missing is the person's to enter on the Connectors page, never in the chat. */
function connectorReply(r, key, op) {
  if (r.ok)
    return [true, `${key} ${op === 'connect' ? 'connected: its tools are offered from the next step' : 'disconnected'}`]
  const why = String(r.error || r.reason || 'the daemon did not accept it')
  const secret = /token|key|credential|auth|env/i.test(why)
  return [
    false,
    secret
      ? `${why}. It needs a secret only the person has: ask them to enter it on the Connectors page (Settings), never to paste it in the chat.`
      : why,
  ]
}

const THIS_CHAT = /^(this|current|here|this chat|the current chat)$/i
const LAST_CHAT = /^(that|last|new|newest|latest|that chat|the new chat|the new one)$/i

export function createSelf({
  getSettings,
  setSettings,
  chats,
  library,
  runner,
  emit,
  providerModels,
  wallpapers,
  notes,
  updater,
  connectors,
}) {
  let madeChat = '' // the chat made last, kept for the page's lifetime
  const say = (v) => (typeof v === 'string' ? v : JSON.stringify(v))

  async function zod_settings({ op = 'get', key, value }, ctx) {
    const now = getSettings()
    if (op === 'get' || op === 'list') {
      const show = (k) => ({
        key: k,
        value: now[k] ?? defaultOf(k) ?? null, // what it is now, or the value it has until it is set
        takes: SETTING_KEYS[k].values || SETTING_KEYS[k].type,
        about: SETTING_KEYS[k].about,
      })
      if (key) return SETTING_KEYS[key] ? [true, say(show(key))] : [false, `no setting "${key}"`]
      return [true, say(Object.keys(SETTING_KEYS).map(show))]
    }
    if (op === 'reset') {
      if (!SETTING_KEYS[key]) return [false, `no setting "${key}"`]
      await setSettings({ [key]: defaultOf(key), ...(SETTING_KEYS[key].also || {}) })
      return [true, `${key} is back to its default (${defaultOf(key) || 'none'}); it was ${now[key] ?? defaultOf(key)}`]
    }
    if (op !== 'set') return [false, 'op is get, set or reset']
    if (!SETTING_KEYS[key]) return [false, `set needs a key: ${Object.keys(SETTING_KEYS).join(', ')}`]
    if (value === undefined || value === null || value === '')
      return [
        false,
        `set needs a value for ${key}: ${[].concat(SETTING_KEYS[key].values || SETTING_KEYS[key].type).join(', ')}. Call zod_settings again with op "set", key "${key}" and a value.`,
      ]
    const c = checkSetting(key, value)
    if (c.error) return [false, c.error]
    if (loosens(key, c.value) && !now.yolo) {
      // a change that lets the agent do more without asking is the person's to allow, every time
      const ok = await ctx.confirm?.(`Allow Zod to change ${key} to ${c.value}? ${SETTING_KEYS[key].about}`)
      if (!ok) return [false, 'the person did not allow it']
    }
    await setSettings({ [key]: c.value, ...(SETTING_KEYS[key].also || {}) })
    return [true, `${key} is now ${c.value} (it was ${now[key] ?? defaultOf(key)}: to undo, set it back to that)`]
  }

  /** The chat a call means: the id given, or (none, "null", "this") the chat the person is in, or (that, new) the one made a moment ago. */
  function chatOf(given, ctx) {
    const g = String(given ?? '').trim()
    if (isGap(given) || !g || THIS_CHAT.test(g)) return ctx?.chatId || ''
    if (LAST_CHAT.test(g)) return madeChat || ctx?.chatId || ''
    return g
  }

  async function chat_manage({ op = 'list', id, title, folder, task, open }, ctx) {
    if (op === 'list') return [true, say((await chats.list()).slice(0, 40))]
    if (op === 'new') {
      const where = isGap(folder) ? (getSettings().workFolder ?? '') : placeOf(folder ?? getSettings().workFolder ?? '')
      const made = await chats.create({
        title: (!isGap(title) && title) || (task ? String(task).slice(0, 60) : 'New chat'),
        folder: where,
      })
      madeChat = made.id // "open that chat", in this run or a later one, means this one
      if (task) runner().start(made.id, String(task), { folder: where })
      if (open || task) emit('', { kind: 'ui_command', action: 'open_run', params: { runId: made.id } })
      return [
        true,
        `made chat ${made.id}${where ? ` in ${where}` : ''}${task ? ' and started it on the task' : ''}${open || task ? '; it is open in the window now' : ''}`,
      ]
    }
    id = chatOf(id, ctx)
    if (!id) return [false, 'which chat? (the id from chat_manage list)']
    if (op === 'rename' && (isGap(title) || !String(title ?? '').trim()))
      return [false, 'what should the chat be called? Ask the person: no title was given']
    if (op === 'delete' && id === ctx.chatId)
      return [false, 'this is the chat you are in: ask the person to delete it, or delete another one']
    const r =
      op === 'rename'
        ? await chats.rename(id, title)
        : op === 'delete'
          ? await chats.remove(id)
          : op === 'move'
            ? await moveChat(id, placeOf(folder), ctx)
            : op === 'compact'
              ? await chats.compact(id)
              : { ok: false, error: 'op is list, new, rename, move, compact or delete' }
    return [r.ok, r.ok ? `${op} done` : r.error || r.reason]
  }

  /** Moving a chat into a folder; for the chat the person is in, that widens or changes what its file tools may reach, so they are asked, and the run goes on there. */
  async function moveChat(id, folder, ctx) {
    if (id === ctx?.chatId && folder && !getSettings().yolo) {
      const ok = await ctx.confirm?.(`Let this chat work in ${folder}? Its file tools will then reach that folder.`)
      if (!ok) return { ok: false, error: 'the person did not allow it' }
    }
    const r = await chats.move(id, folder)
    if (r.ok && id === ctx?.chatId && ctx?.st?.settings) ctx.st.settings.workFolder = folder
    return r
  }

  async function library_manage({ op = 'list', kind = 'skill', name, description, tools, body }) {
    const k = kind === 'agent' ? 'agents' : 'skills'
    if (op === 'list')
      return [
        true,
        say(
          (await library[k]()).map((x) => ({
            name: x.name,
            description: x.description,
            ...(k === 'agents' ? { tools: x.tools } : {}),
          })),
        ),
      ]
    if (op === 'get') {
      const x = (await library[k]()).find((y) => y.name === name)
      return x ? [true, say(x)] : [false, `no ${kind} called "${name}"`]
    }
    if (op === 'save') return library.save(k, { name, description, tools, body })
    if (op === 'remove') return library.remove(k, name)
    return [false, 'op is list, get, save or remove']
  }

  async function zod_open({ page, search, chat }, ctx) {
    if (isGap(page)) page = undefined
    if (isGap(search)) search = undefined
    if (chat != null && !isGap(chat) && String(chat).trim()) chat = chatOf(chat, ctx)
    else if (!page && search == null && madeChat)
      chat = madeChat // nothing said: the chat just made
    else chat = undefined
    if (page) emit('', { kind: 'ui_command', action: 'open_page', params: { page: String(page) } })
    else if (search != null) emit('', { kind: 'ui_command', action: 'open_search', params: { q: String(search) } })
    else if (chat) emit('', { kind: 'ui_command', action: 'open_run', params: { runId: String(chat) } })
    else return [false, 'say a page (Settings, Routines, Connectors, Usage, Wallpaper), a search, or a chat id']
    return [true, 'opened in the window']
  }

  /** The models the linked provider offers (its own /models list), filtered by a word. */
  async function models_list({ query = '' }) {
    const r = await providerModels()
    if (!r.ok) return [false, r.error]
    const q = String(query).toLowerCase()
    const hit = r.models.filter((m) => m.toLowerCase().includes(q))
    return [
      true,
      `${hit.length} of ${r.models.length} models${q ? ` match "${query}"` : ''}: ${hit.slice(0, 60).join(', ')}${hit.length > 60 ? ', ...' : ''}`,
    ]
  }

  /** Wallpapers from the library (addresses name their folders, so a word finds them), and setting one. */
  async function wallpaper_manage({ op = 'list', query = '', count = 6, url }) {
    if (op === 'set') {
      if (!/^https?:\/\//.test(String(url || ''))) return [false, 'give the address of a wallpaper from list']
      emit('', { kind: 'ui_command', action: 'set_wallpaper', params: { url: String(url) } })
      return [true, 'wallpaper set']
    }
    const all = await wallpapers()
    const words = String(query)
      .toLowerCase()
      .split(/[\s,]+/)
      .filter(Boolean)
    const pool = words.length ? all.filter((u) => words.every((w) => u.toLowerCase().includes(w))) : all
    const pick = [...pool].sort(() => Math.random() - 0.5).slice(0, Math.min(12, Math.max(1, Number(count) || 6)))
    if (!pick.length)
      return [
        true,
        `no wallpaper matches "${query}" (${all.length} in the library: try a colour, a place or a mood word)`,
      ]
    return [
      true,
      `${pool.length} match${words.length ? '' : ' (all)'}. Show them as pictures with their addresses so the person can choose, then set the chosen one with op set and its address:\n${pick.map((u, i) => `${i + 1}. ![wallpaper ${i + 1}](${previewOf(u)}) ${u}`).join('\n')}`,
    ]
  }

  /** The bell, as lines: how many, and each with its id (for read and dismiss). */
  async function bellList(unread, limit) {
    const all = await notes.read()
    const shown = (unread ? all.filter((n) => !n.read) : all).slice(0, Math.min(50, Math.max(1, Number(limit) || 20)))
    const line = (n) =>
      `${n.id}: ${n.read ? '' : '(unread) '}${n.title}${n.body ? ` — ${String(n.body).slice(0, 120)}` : ''}`
    return `${all.length} in all, ${all.filter((n) => !n.read).length} unread. ${shown.map(line).join('\n')}`
  }

  /** The bell: what is in it, and marking, dismissing or clearing (the same operations as the buttons on the Notifications card). */
  async function notifications_manage({ op = 'list', id, unread = false, limit = 20 }, ctx) {
    if (!notes) return [false, 'notifications are not available here']
    if (op === 'list') return [true, await bellList(unread, limit)]
    if (!['read', 'readAll', 'dismiss', 'clear'].includes(op))
      return [false, 'op is list, read, readAll, dismiss or clear']
    if (['read', 'dismiss'].includes(op) && !id) return [false, `${op} needs the id from list`]
    const before = (await notes.read()).length
    if (
      op === 'clear' &&
      before &&
      !(await ctx?.confirm?.(`Delete all ${before} notifications? This cannot be undone.`))
    )
      return [false, 'the person did not allow it']
    const r = await notes.op({ op, id })
    if (!r.ok) return [false, r.error || 'did not work']
    const said = { readAll: 'all marked as read', clear: `cleared ${before} notifications` }
    return [true, said[op] || `${op} done for ${id}`]
  }

  /** The connectors (other MCP servers the daemon runs): what is connected and on offer, connecting one (from the catalog, or a custom command) and disconnecting it. */
  async function connectors_manage(a) {
    if (!connectors) return [false, 'connectors are not available here']
    const op = a.op || 'list'
    if (op === 'list') return listConnectors(connectors)
    if (op !== 'connect' && op !== 'disconnect') return [false, 'op is list, connect or disconnect']
    const key = String(a.id || a.name || '').trim()
    if (!key || isGap(key))
      return [
        false,
        'which connector? give its id from list (or, for a new one, a name and the command that starts it)',
      ]
    const r = await connectors.op(key, op, op === 'connect' ? connectBody(a, key) : {})
    return connectorReply(r, key, op)
  }

  /** Where updating stands, a check for a newer version, and (only when the person allows it) installing it, which reloads the page. */
  async function update_manage({ op = 'status' }, ctx) {
    if (!updater) return [false, 'updates are not available here']
    if (op === 'check') await updater.check()
    else if (op === 'apply') {
      if (!updater.available()) return [false, 'there is no newer version to install: check first']
      const ok = await ctx.confirm?.('Install the newer Zod now? The page reloads; your chats and settings stay.')
      if (!ok) return [false, 'the person did not allow it']
      await updater.apply()
      return [true, 'installing: the page reloads now']
    } else if (op !== 'status') return [false, 'op is status, check or apply']
    const s = updater.status()
    return [
      true,
      s.state === 'available'
        ? `a newer version is ready: v${s.info?.version} (running v${s.current}). Ask the person before installing it.`
        : `up to date: running v${s.current}${s.error ? ` (the check said: ${s.error})` : ''}`,
    ]
  }

  return {
    zod_settings,
    chat_manage,
    library_manage,
    zod_open,
    models_list,
    wallpaper_manage,
    notifications_manage,
    update_manage,
    connectors_manage,
  }
}
