// ── The routes core keeps for the window: the one search, the model provider, the system ───────────────────────────────────────────
// /flow/search  the one search behind the palette and the composer: the window sends what it can see, this ranks it by the words each row
//               carries and adds the sections and what is known (the Knowledge connector) (the actions list is empty)
//               run (the Flows connector). /flow/search-ai is its second step: when those words found nothing, what the linked model thinks
//               the person meant.
// /flow/llm/test, /flow/system   the linked model, the machine
// (the paths keep the name they had; /mcp and /flow/mcp-settings are Flows': server/flows)

import { PERSON_ONLY_SETTINGS } from '../../shared/person-only.js'
import { clearChats, listChats, removeChat, renameChat } from '../../zod/chats.js'
import { callExtension, registerSaved, saveExtension } from '../../zod/extensions.js'
import { zodSelf } from '../../zod/self.js'
import { setSetting } from '../../zod/settings.js'
import { registry } from '../capability/bridge.js'
import { statePath } from '../core/data-root.js'
import { writeJson } from '../core/files.js'
import { approveFolder, removeFolder, saveFolder, setOn, setSafeMode, undoFolder } from '../core/routine-folders.js'
import {
  describeFolder,
  foldersView,
  registerRoutineTools,
  testFolder,
  validateFolder,
} from '../schedules/routine-hooks.js'
import '../agent/model-capabilities.js'
import '../agent/routine-chats.js'
import '../agent/subagent.js'
import { setCapabilityPolicy, zodInspect, zodSnapshot } from '../../zod/snapshot.js'

const json = (o, init) => Response.json(o, init)

export function createCoreRoutes({ patch = () => {} } = {}) {
  try {
    registerSaved()
  } catch {
    /* the registry is not ready: the first call tries again */
  }
  return async function handle(req, url, remote = false) {
    const path = url.pathname

    // The context window of the model in use: what the model reports (or its family's published size), unless the person typed one in Settings.
    if (path === '/flow/llm/window' && req.method === 'GET') {
      if (remote) return json({ ok: false, error: 'model metadata is read on this computer only' }, { status: 403 })
      const { appSettings } = await import('../core/settings.js')
      const st = appSettings()
      const typed = Number(st.llmContextWindow)
      const r = await registry.call(
        'model.window',
        {},
        { source: 'person', override: 'allow', reason: 'model context window' },
      )
      const found = r.ok ? r.value : null
      return json(
        typed > 4000 && typed !== 128000
          ? { window: typed, source: 'settings' }
          : found || { window: 128000, source: 'default' },
      )
    }
    // The zod object as the panel shows it: what the AI is told, what it can call and the person's off/ask/allow for each call
    if (path === '/flow/zod' && req.method === 'GET') {
      if (remote) return json({ ok: false, error: 'the object answers on this computer only' }, { status: 403 })
      return json({ ok: true, ...zodSnapshot(registry, { promptOn: process.env.ZOD_OBJECT_PROMPT === '1' }) })
    }
    if (path === '/flow/zod/inspect' && req.method === 'GET') {
      if (remote) return json({ ok: false, error: 'the object answers on this computer only' }, { status: 403 })
      const found = zodInspect(registry, url.searchParams.get('path'))
      return json(
        found ? { ok: true, ...found } : { ok: false, error: 'no such call' },
        found ? undefined : { status: 404 },
      )
    }
    if (path === '/flow/zod/policy' && req.method === 'POST') {
      if (remote) return json({ ok: false, error: 'the object answers on this computer only' }, { status: 403 })
      const { keys, policy } = await req.json().catch(() => ({}))
      const ok =
        ['off', 'ask', 'allow', ''].includes(policy) &&
        Array.isArray(keys) &&
        setCapabilityPolicy(registry, keys.slice(0, 500).map(String), policy)
      return json({ ok }, ok ? undefined : { status: 400 })
    }
    // Extensions: one small sandboxed program each, registered as the capability code.<id> (so the person's off/ask/allow and the effect
    // record apply). Nothing is auto-approved here: an effect that needs a yes is refused, the person allows the call instead.
    // ── The object, two ways ──────────────────────────────────────────────────────────────────────────────────────────────────
    // Extensions: saved in the object, registered as code.<id>, and pushed to every window; the window and Zod itself save through
    // the same door. Run needs the call set to Allow (never auto-approved). This computer only.
    if (
      path.startsWith('/flow/zod/') &&
      ['extend', 'call', 'ui', 'self', 'chats', 'setting', 'routines'].includes(path.split('/')[3])
    ) {
      if (remote) return json({ ok: false, error: 'the object answers on this computer only' }, { status: 403 })
      const sub = path.split('/').slice(3).join('/')
      try {
        if (sub === 'extend' && req.method === 'POST') {
          const meta = await req.json().catch(() => ({}))
          return json({ ok: true, extension: saveExtension(meta, { patch }) })
        }
        if (sub === 'call' && req.method === 'POST') {
          const { id, input } = await req.json().catch(() => ({}))
          registerSaved()
          const r = await callExtension(String(id || ''), input)
          return json(r?.ok === false ? { ok: false, error: r.error } : { ok: true, value: r?.value ?? r })
        }
        // what the window shows now, told by the window, so the object knows where the person is (zod_self reads it)
        if (sub === 'ui' && req.method === 'POST') {
          const b = await req.json().catch(() => ({}))
          writeJson(statePath('ui.json'), {
            view: String(b.view || '').slice(0, 40),
            chat: String(b.chat || '').slice(0, 80),
            theme: String(b.theme || '').slice(0, 20),
            at: Date.now(),
          })
          return json({ ok: true })
        }
        if (sub === 'self' && req.method === 'GET') return json({ ok: true, ...zodSelf() })
        // a setting: the same door the agent's app_set_setting uses (PERSON_ONLY settings are refused here as there)
        if (sub === 'setting' && req.method === 'POST') {
          const { key, value } = await req.json().catch(() => ({}))
          if (PERSON_ONLY_SETTINGS.has(String(key)))
            return json({ ok: false, error: `${key} is changed by the person only` }, { status: 403 })
          return json({ ok: true, ...setSetting(String(key), value, { patch }) })
        }
        // routine folders: the person's own door (the model's is zod.routines, which asks). Every change is snapshotted and logged by core/routine-folders.js.
        if (sub === 'routines' && req.method === 'GET') return json({ ok: true, ...foldersView() })
        if (sub === 'routines' && req.method === 'POST') {
          const { op, name, on, text, file } = await req.json().catch(() => ({}))
          const by = 'person'
          const n = String(name ?? '')
          // what only the person decides (approving code, safe mode) is here and nowhere the model can reach
          const answers = {
            switch: () => {
              setOn(n, on !== false, { by })
              registerRoutineTools(registry)
            },
            save: () => saveFolder(n, text, { by, file: file || 'CONTEXT.md' }),
            remove: () => removeFolder(n, { by }),
            undo: () => undoFolder(n, { by }),
            approve: () => {
              approveFolder(n, { by })
              registerRoutineTools(registry)
            },
            safe: () => setSafeMode(name === true || name === 'on', { by }),
          }
          if (op === 'describe') return json({ ok: true, ...describeFolder(n) })
          if (op === 'validate') return json({ ok: true, problems: validateFolder(n) })
          if (op === 'test') return json({ ok: true, ...(await testFolder(n)) })
          if (!answers[op])
            return json(
              { ok: false, error: 'op is switch, save, remove, undo, approve, safe, describe, validate or test' },
              { status: 400 },
            )
          answers[op]()
          return json({ ok: true, ...foldersView() })
        }
        // chats: list, rename, delete; the same door Zod's own chat tools use
        if (sub === 'chats' && req.method === 'GET') return json({ ok: true, chats: listChats() })
        if (sub === 'chats' && req.method === 'POST') {
          const { op, id, title } = await req.json().catch(() => ({}))
          if (op === 'rename') return json({ ok: true, ...renameChat(String(id), title, { patch }) })
          if (op === 'delete') return json({ ok: true, ...removeChat(String(id), { patch }) })
          if (op === 'clear') return json({ ok: true, ...clearChats({ patch }) })
          return json({ ok: false, error: 'op is rename, delete or clear' }, { status: 400 })
        }
      } catch (e) {
        return json({ ok: false, error: String(e?.message || e) }, { status: 400 })
      }
    }
    return null
  }
}
