// ── The app itself, as capabilities of the zod object ──────────────────────────────────────────────────────────────────────────────
// A routine (or any script) reaches everything the app keeps through zod.<family>.<action>: files, the terminal, the browser and the connectors are
// there already; this adds the rest of what a person does in the window: settings (and so the theme, the wallpaper, the model), the folders
// they work in and each folder's own settings (<folder>/.zod/settings.json), chats, and the bell. Reading is free; a change asks the person,
// or, for a routine nobody is watching, runs only when that capability is set to allow. The settings that give the agent new powers stay the
// person's (shared/person-only.js): no routine can change them, whatever it is allowed.
import { defineCapability } from '../../shared/capability/kernel.js'
import { PERSON_ONLY_SETTINGS } from '../../shared/person-only.js'
import { settingsProblem } from '../../shared/settings-catalog.js'
import { listChats, removeChat, renameChat } from '../../zod/chats.js'
import { setSetting } from '../../zod/settings.js'
import { health, icmNote, icmRead, tidy } from '../agent/maintenance-tools.js'
import { openScreen } from '../agent/show-tool.js'
import { autoStatus } from '../backup/git-auto.js'
import * as gitSync from '../backup/git-sync.js'
import { registry } from '../capability/bridge.js'
import { everything as connectorList } from '../connectors/connector-registry.js'
import { readFolderSettings, saveFolderSettings } from '../core/folder-settings.js'
import { addNotification, notificationsOp, readNotifications } from '../core/notifications.js'
import { publicSettings, updateSettings } from '../core/settings.js'
import { readShortcuts, removeShortcut, saveShortcut } from '../core/shortcuts.js'
import { read as readWorkspace } from '../core/workspace.js'
import { setDesktopPicture } from '../desktop/desktop-bridge.js'
import { doCapabilities } from './app-do-capabilities.js'

const ANY = { json: { type: 'object', additionalProperties: true } }

const projects = () => {
  try {
    const doc = JSON.parse(readWorkspace('projects.json') || '{}')
    return Array.isArray(doc.projects) ? doc.projects : []
  } catch {
    return []
  }
}

const capabilities = () => [
  defineCapability({
    id: 'app.settings_get',
    summary: 'Every setting now (SETTINGS.md lists them): theme, wallpaper, model, language, permissions. Never a key.',
    input: {},
    risk: 'read',
    run: () => publicSettings(),
  }),
  defineCapability({
    id: 'app.settings_set',
    summary:
      'Change one setting, for example colorTheme, wallUrl (the wallpaper), wallOn, dim, llmModel. Not the ones that widen what the agent may do.',
    input: { key: 'string', value: 'json' },
    risk: 'write',
    confirm: (a) => `Set ${a.key} to ${JSON.stringify(a.value)}`,
    run: (a) => {
      if (PERSON_ONLY_SETTINGS.has(String(a.key))) throw new Error(`${a.key} is changed by the person only`)
      const problem = settingsProblem({ [a.key]: a.value })
      if (problem) throw new Error(problem)
      return setSetting(a.key, a.value)
    },
  }),
  defineCapability({
    id: 'app.folders_list',
    summary: 'The folders the person works in: id, name and path.',
    input: {},
    risk: 'read',
    run: () => projects().map((p) => ({ id: p.id, name: p.name, folder: p.folder })),
  }),
  defineCapability({
    id: 'app.folder_settings_get',
    summary: "A folder's own settings (its .zod/settings.json): null when it has none yet.",
    input: { folder: 'string' },
    risk: 'read',
    run: (a) => readFolderSettings(a.folder),
  }),
  defineCapability({
    id: 'app.folder_settings_set',
    summary:
      "Change some of a folder's own settings: { folder, settings: { key: value } }. Not the ones that widen what the agent may do.",
    input: { folder: 'string', settings: 'json' },
    risk: 'write',
    confirm: (a) => `Change the settings of the folder ${a.folder}: ${Object.keys(a.settings || {}).join(', ')}`,
    run: (a) => {
      const changes = a.settings && typeof a.settings === 'object' ? a.settings : {}
      for (const k of Object.keys(changes))
        if (PERSON_ONLY_SETTINGS.has(k)) throw new Error(`${k} is changed by the person only`)
      const problem = settingsProblem(changes)
      if (problem) throw new Error(problem)
      const now = readFolderSettings(a.folder) || {}
      saveFolderSettings(a.folder, { ...now, ...changes })
      return { folder: a.folder, changed: Object.keys(changes) }
    },
  }),
  defineCapability({
    id: 'app.chats_list',
    summary: 'The chats: id, title and when.',
    input: {},
    risk: 'read',
    run: () => listChats(),
  }),
  defineCapability({
    id: 'app.chat_rename',
    summary: 'Rename a chat.',
    input: { id: 'string', title: 'string' },
    risk: 'write',
    confirm: (a) => `Rename chat ${a.id} to "${a.title}"`,
    run: (a) => renameChat(a.id, a.title),
  }),
  defineCapability({
    id: 'app.chat_delete',
    summary: 'Delete a chat.',
    input: { id: 'string' },
    risk: 'destroy',
    confirm: (a) => `Delete chat ${a.id}`,
    run: (a) => removeChat(a.id),
  }),
  defineCapability({
    id: 'app.shortcuts_list',
    summary: 'The keyboard shortcuts the person added: { id, keys, label, action }. (Zod\u2019s own are not listed.)',
    input: {},
    risk: 'read',
    run: () => readShortcuts(),
  }),
  defineCapability({
    id: 'app.shortcuts_save',
    summary:
      'Add or change a keyboard shortcut: { id, keys, label, action }. action: { type: prompt|routine|open, … }: see workspace/README.',
    input: { id: 'string', keys: 'string', label: 'string', action: 'json' },
    risk: 'write',
    confirm: (a) =>
      `${readShortcuts().some((x) => x.id === a.id) ? 'Change' : 'Add'} the shortcut ${a.keys}: ${a.label}`,
    run: (a) => saveShortcut(a),
  }),
  defineCapability({
    id: 'app.shortcuts_remove',
    summary: 'Remove a keyboard shortcut by its id.',
    input: { id: 'string' },
    risk: 'write',
    confirm: (a) => `Remove the shortcut ${a.id}`,
    run: (a) => removeShortcut(a.id),
  }),
  defineCapability({
    id: 'app.browser_status',
    summary:
      'Is the Chrome extension linked? { enabled (Browser control), connected, extension folder, version, browsers found }.',
    input: {},
    risk: 'read',
    run: async () => {
      const bb = await import('../agent/browser.js')
      const ex = await import('../agent/browser-ext.js')
      return {
        enabled: bb.enabled(),
        connected: bb.connected(),
        extensionFolder: ex.ensureExtensionFolder().path,
        extensionVersion: ex.extensionVersion(),
        browsers: ex.installedBrowsers().map((b) => b.name),
      }
    },
  }),
  defineCapability({
    id: 'app.browser_setup',
    summary:
      'Write the Chrome extension to a folder, open chrome://extensions and show the folder. The person then loads it (see browser_status).',
    input: {},
    risk: 'external',
    confirm: () => 'Install the Chrome extension: write it to a folder and open Chrome on its extensions page',
    run: async () => (await import('../agent/browser-ext.js')).setupExtension({}),
  }),
  defineCapability({
    id: 'app.health',
    summary: 'How Zod is doing: folder sizes, counts, what is stale and the disk, with advice. Read-only.',
    input: {},
    risk: 'read',
    run: () => health(),
  }),
  defineCapability({
    id: 'app.tidy',
    summary:
      'Remove old read notifications, records and settings backups: { what, olderThanDays, apply }. A preview unless apply is true.',
    input: ANY,
    risk: 'write',
    confirm: (a) => `Tidy Zod: remove ${a.what || 'all'} older than ${Number(a.olderThanDays) || 30} days`,
    run: (a) => tidy(a || {}),
  }),
  defineCapability({
    id: 'app.icm_read',
    summary: "Read the ICM (the agent's own work files): { op: list | tail | read | search, kind, name?, query? }.",
    input: ANY,
    risk: 'read',
    run: (a) => icmRead(a || {}),
  }),
  defineCapability({
    id: 'app.icm_note',
    summary: 'Add one line to the ICM: { kind: experience | objectives | decisions, text, why?, tags? }.',
    input: ANY,
    risk: 'write',
    confirm: (a) => `Note in the ICM (${a.kind || 'experience'}): ${String(a.text || '').slice(0, 80)}`,
    run: (a) => icmNote(a || {}),
  }),
  defineCapability({
    id: 'app.notifications_list',
    summary: 'What needs the person: the bell, newest first, { unread?, limit? } -> id, title, body, tone, at, read.',
    input: ANY,
    risk: 'read',
    run: (a) =>
      readNotifications()
        .filter((n) => (a?.unread ? !n.read : true))
        .slice(0, Math.max(1, Math.min(200, Number(a?.limit) || 30)))
        .map((n) => ({ id: n.id, title: n.title, body: n.body, tone: n.tone, at: n.at, read: !!n.read, link: n.link })),
  }),
  defineCapability({
    id: 'app.notifications_op',
    summary: 'Change the bell: { op: read | readAll | dismiss | clear, id? }.',
    input: ANY,
    risk: 'write',
    confirm: (a) => `Notifications: ${a?.op || ''}${a?.id ? ` ${a.id}` : ''}`,
    run: (a) => notificationsOp({ op: String(a?.op || ''), id: a?.id }),
  }),
  defineCapability({
    id: 'app.connectors_list',
    summary: 'The connected apps: id, name, status (connected or not), error and how many tools.',
    input: {},
    risk: 'read',
    run: () =>
      connectorList().map((c) => ({
        id: c.id,
        name: c.name || c.id,
        status: c.status,
        error: c.error || '',
        tools: (c.tools || []).length,
      })),
  }),
  defineCapability({
    id: 'app.search',
    summary: 'Search chats, notifications and connectors by words: { q, limit? } -> matches with where they are.',
    input: ANY,
    risk: 'read',
    run: (a) => {
      const q = String(a?.q || '')
        .toLowerCase()
        .trim()
      const lim = Math.max(1, Math.min(50, Number(a?.limit) || 10))
      if (q.length < 2) return { error: 'say what to look for (two letters or more)' }
      const has = (x) =>
        String(x || '')
          .toLowerCase()
          .includes(q)
      return {
        chats: listChats()
          .filter((c) => has(c.title))
          .slice(0, lim),
        notifications: readNotifications()
          .filter((n) => has(n.title) || has(n.body))
          .slice(0, lim)
          .map((n) => ({ id: n.id, title: n.title, at: n.at })),
        connectors: connectorList()
          .filter((c) => has(c.name) || has(c.id))
          .slice(0, lim)
          .map((c) => ({ id: c.id, name: c.name || c.id })),
      }
    },
  }),
  defineCapability({
    id: 'app.wallpaper_favourite',
    summary: 'Keep a wallpaper as a favourite, or take it out: { url, on } (the heart on the picture).',
    input: ANY,
    risk: 'write',
    confirm: (a) => `${a?.on === false ? 'Remove' : 'Keep'} a wallpaper as a favourite`,
    run: (a) => {
      const url = String(a?.url || '')
      if (!/^https?:\/\//.test(url) && !url.startsWith('./')) return { error: "url is the picture's address" }
      let favs = []
      updateSettings((s) => {
        const cur = Array.isArray(s.wallFavs) ? s.wallFavs : []
        favs = a?.on === false ? cur.filter((x) => x !== url) : [url, ...cur.filter((x) => x !== url)].slice(0, 200)
        return { ...s, wallFavs: favs }
      })
      return { ok: true, favourites: favs.length }
    },
  }),
  defineCapability({
    id: 'app.show',
    summary:
      'Show, open or let me see a screen of the app in a chat: { screen, section? } (wallpapers, settings, colour themes, routines, connectors...). Returns the block.',
    input: ANY,
    risk: 'read',
    run: (a) => openScreen(a || {}),
  }),
  defineCapability({
    id: 'app.wallpaper_desktop',
    summary:
      "Put one wallpaper on the computer's own desktop (not the app): { url } of a picture from the library or one you have.",
    input: ANY,
    risk: 'external',
    confirm: (a) =>
      `Set the desktop picture to ${String(a?.url || '')
        .split('/')
        .pop()}`,
    run: async (a) => {
      const url = String(a?.url || '')
      if (!url) return { error: "url is the picture's address" }
      const r = await setDesktopPicture(url)
      if (r?.ok !== false) updateSettings((s) => ({ ...s, wallDesktopUrl: url }))
      return r
    },
  }),
  defineCapability({
    id: 'app.backup_status',
    summary: 'The Git backup: linked or not, the repository, when it last worked, and why it did not.',
    input: {},
    risk: 'read',
    run: async () => ({ ...(await gitSync.status({ check: false })), auto: autoStatus() }),
  }),
  defineCapability({
    id: 'app.backup_now',
    summary: 'Back the folder up to the linked Git repository now.',
    input: {},
    risk: 'external',
    confirm: () => 'Back up to Git now',
    run: () => gitSync.push(),
  }),
  defineCapability({
    id: 'app.notify',
    summary: 'Put a line in the bell: { title, body?, tone? } (tone: info, success, warning, error).',
    input: ANY,
    risk: 'write',
    confirm: (a) => `Tell the person: ${a.title}`,
    run: (a) => ({ ok: !!addNotification({ title: String(a.title || ''), body: a.body, tone: a.tone }) }),
  }),
]

/** Add what is not there yet; never replace a registration. */
export function registerAppCapabilities(reg = registry) {
  for (const cap of [...capabilities(), ...doCapabilities()]) if (!reg.get(cap.id)) reg.add(cap)
}
