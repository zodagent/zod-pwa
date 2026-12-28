// What the agent does to Zod itself: read and change settings, make, rename, move and delete chats, make and remove skills and agents, open a page. Each handler
// takes (args, ctx) and answers [ok, words]. ctx: { confirm(text) -> Promise<boolean>, chatId, ui(action, params) }.
import { checkSetting, defaultOf, loosens, SETTING_KEYS } from '../../../shared/settings-keys.js'

import { previewOf } from './wallpapers.js'

export function createSelf({ getSettings, setSettings, chats, library, runner, emit, providerModels, wallpapers }) {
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

  async function chat_manage({ op = 'list', id, title, folder, task }, ctx) {
    if (op === 'list') return [true, say((await chats.list()).slice(0, 40))]
    if (op === 'new') {
      const where = folder ?? getSettings().workFolder ?? ''
      const made = await chats.create({
        title: title || (task ? String(task).slice(0, 60) : 'New chat'),
        folder: where,
      })
      if (task) runner().start(made.id, String(task), { folder: where })
      return [true, `made chat ${made.id}${task ? ' and started it on the task' : ''}`]
    }
    if (!id) return [false, 'which chat? (the id from chat_manage list)']
    if (op === 'delete' && id === ctx.chatId)
      return [false, 'this is the chat you are in: ask the person to delete it, or delete another one']
    const r =
      op === 'rename'
        ? await chats.rename(id, title)
        : op === 'delete'
          ? await chats.remove(id)
          : op === 'move'
            ? await chats.move(id, folder || '')
            : op === 'compact'
              ? await chats.compact(id)
              : { ok: false, error: 'op is list, new, rename, move, compact or delete' }
    return [r.ok, r.ok ? `${op} done` : r.error || r.reason]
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

  async function zod_open({ page, search, chat }) {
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

  return { zod_settings, chat_manage, library_manage, zod_open, models_list, wallpaper_manage }
}
