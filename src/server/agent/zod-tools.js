// ── zod_setting, zod_set, zod_routine: Zod changing itself, one call each ───────────────────────────────────────────────────────────────
// A person can ask the agent to change Zod ("make it light", "turn the sound off", "stop the morning routine"). These three tools do exactly that with
// plain arguments (which setting, which value; which routine, which action), so the decision model reads them off the request in one step and the
// language model is not needed to work out how. They go through the same doors as everything else: settings.json is written by filesWrite (the same
// checks: a value the page cannot take is refused with what it can take, and the settings that give the agent powers or hold a secret are the person's
// alone), and routines by the routines module. A change asks first like any other write.
import { defineTool, Type } from '../../engine/define.js'
import { PERSON_ONLY_SETTINGS } from '../../shared/person-only.js'
import { SETTINGS } from '../../shared/settings-catalog.js'
import { isVaultFolder, readFolderSettings, setFolderSetting } from '../core/folder-settings.js'
import { isSecret } from '../core/secrets.js'
import { appSettings } from '../core/settings.js'
import { filesRead, filesWrite } from './files-tools.js'
import { openScreen, screenFor } from './show-tool.js'

const text = (value, isError = false) => ({
  output: [{ type: /** @type {const} */ ('text'), text: typeof value === 'string' ? value : JSON.stringify(value) }],
  isError,
})
const clip = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s))
const FILE = 'workspace/settings.json'

/** The settings the agent may change: every one of the catalog except the person's own (powers, secrets). */
export const changeable = () => SETTINGS.filter((s) => !PERSON_ONLY_SETTINGS.has(s.key) && !isSecret(s.key, 'x'))

const YES = /^(on|yes|true|enable|enabled|show|shown|1)$/i
const NO = /^(off|no|false|disable|disabled|hide|hidden|0)$/i
const words = (s) =>
  String(s)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)

/** What a person's words mean for one setting: the value to write, or an error that says what it takes. */
export function coerce(setting, raw) {
  const v = String(raw ?? '').trim()
  if (setting.kind === 'bool') {
    if (YES.test(v)) return { value: true }
    if (NO.test(v)) return { value: false }
    return { error: `${setting.key} is on or off, not "${v}"` }
  }
  if (setting.kind === 'number') {
    const n = Number(v)
    return Number.isFinite(n) && n >= setting.min && n <= setting.max
      ? { value: n }
      : { error: `${setting.key} is a number from ${setting.min} to ${setting.max}, not "${v}"` }
  }
  if (setting.kind === 'choice') {
    const values = setting.values.map(String),
      exact = values.find((x) => x.toLowerCase() === v.toLowerCase())
    if (exact) return { value: exact }
    // the nearest by shared words (the colour themes are sentences: "forest at night" finds "calm forest at night")
    const w = new Set(words(v)),
      scored = values.map((x) => [x, words(x).filter((t) => w.has(t)).length]).sort((a, b) => b[1] - a[1])
    if (w.size && scored[0][1] > 0 && scored[0][1] > (scored[1]?.[1] ?? 0)) return { value: scored[0][0] }
    return { error: `${setting.key} cannot be "${v}": use one of ${values.join(', ')}` }
  }
  return { value: v }
}

/** Set one setting in workspace/settings.json through the same write (and the same checks) as any file write. */
export function setSetting(key, raw, base, own) {
  const setting = SETTINGS.find((s) => s.key === key)
  if (!setting) return { error: `no setting "${key}"; zod_setting lists them` }
  if (PERSON_ONLY_SETTINGS.has(key) || isSecret(key, 'x'))
    return { error: `${key} is changed by the person, in Settings, not by the agent` }
  const c = coerce(setting, raw)
  if (c.error) return { error: c.error }
  // the agent works in one folder: that folder is its own vault, so the change goes to the folder's settings and the main ones stay as they are
  const folder = base === undefined ? appSettings().workFolder : ''
  if (folder && isVaultFolder(folder)) {
    const r = setFolderSetting(folder, key, c.value)
    return { ok: true, setting: key, was: r.was ?? setting.default, now: c.value, in: 'this folder' }
  }
  let now = {}
  try {
    now = JSON.parse(filesRead(FILE, 0, base, own).content)
  } catch {
    /* no settings file yet: this one is the first */
  }
  try {
    filesWrite(FILE, JSON.stringify({ ...now, [key]: c.value }, null, 2), base, own)
  } catch (e) {
    return { error: String(e?.message || e) }
  }
  return { ok: true, setting: key, was: now[key] ?? setting.default, now: c.value }
}

/** For each setting that takes a few values, those (on and off for a switch). */
const valuesBy = () =>
  Object.fromEntries(
    changeable().flatMap((s) =>
      s.kind === 'bool' ? [[s.key, ['on', 'off']]] : s.kind === 'choice' ? [[s.key, s.values.map(String)]] : [],
    ),
  )
const settingEnum = () => changeable().map((s) => s.key)
const settingWords = () => Object.fromEntries(changeable().map((s) => [s.key, clip(`${s.label}: ${s.what}`, 110)]))

export const zodTools = () => [
  defineTool({
    name: 'zod_setting',
    replay: 'safe',
    description:
      'Look at Zod’s own settings: one by name (its value, what it takes, its default) or, with no name, all the ones you may change with their values. Read this before zod_set when unsure of the options.',
    parameters: Type.Object({
      setting: Type.Optional(Type.String({ enum: settingEnum(), enumDescriptions: settingWords() })),
    }),
    async execute({ setting }) {
      let now = {}
      try {
        now = JSON.parse(filesRead(FILE).content)
      } catch {
        /* defaults */
      }
      now = { ...now, ...(readFolderSettings(appSettings().workFolder) || {}) } // in a folder: what that folder's vault says
      const view = (s) => ({
        setting: s.key,
        value: now[s.key] ?? s.default,
        default: s.default,
        takes:
          s.kind === 'choice'
            ? s.values
            : s.kind === 'bool'
              ? ['on', 'off']
              : s.kind === 'number'
                ? `${s.min} to ${s.max}`
                : 'text',
        what: s.what,
      })
      if (setting) {
        const s = changeable().find((x) => x.key === setting)
        return s ? text(view(s)) : text({ error: `${setting} is the person's to change, or does not exist` }, true)
      }
      return text(changeable().map((s) => ({ setting: s.key, value: now[s.key] ?? s.default })))
    },
  }),
  defineTool({
    name: 'zod_set',
    description:
      'Turn a setting on or off or change it: the sound off, dark mode, a colour theme, the wallpaper on or off, the language and more (NOT to open or look at a screen: that is zod_show). ONE value at a time. Say which setting and the value in plain words (on, off, light, a theme’s name). It asks first. The settings that give the agent powers are the person’s alone.',
    parameters: Type.Object({
      setting: Type.String({ enum: settingEnum(), enumDescriptions: settingWords() }),
      // what the value can be, for each setting that takes a few: the decision model chooses it after the setting (the free-text ones it leaves to the writer)
      value: Type.String({ dependsOn: 'setting', enumsBy: valuesBy() }),
    }),
    async execute({ setting, value }) {
      const r = setSetting(setting, value)
      return text(r, !!r.error)
    },
  }),
  defineTool({
    name: 'zod_ui',
    replay: 'safe',
    description:
      'Show the person something in the chat as a component the decision model builds (NOT a screen of the app: wallpapers, settings, routines, connectors, notifications and the like are shown with zod_show): a form to fill in (say the questions, with their options and scales: "ask me where to, how many nights, train or plane"), a view of their own data ("show my messages by weekday as bars"), or a dashboard of several. It appears in the chat at once; their answers come back as their next message.',
    parameters: Type.Object({ request: Type.String() }),
    async execute({ request }) {
      const named = screenFor(request) // a screen of the app is shown as itself (zod_show), not drawn again from words
      if (named) {
        const r = openScreen({ screen: named })
        return text({
          ok: true,
          screen: r.screen,
          block: r.block,
          say: 'Put the block in your answer exactly as it is; it draws the screen in the chat.',
        })
      }
      const { effectiveSettings } = await import('../core/folder-settings.js')
      const { composeFromWords } = await import('./ui-compose.js')
      const r = await composeFromWords(String(request || ''), effectiveSettings())
      return text(r.ok ? { ok: true, ui: r.spec, shown: 'It is in the chat now.' } : { error: r.error }, !r.ok)
    },
  }),
  defineTool({
    name: 'zod_routine',
    description:
      'Look at or run Zod’s routines (the things it does on its own): list them, turn one on or off, or run one now. Say the action and the routine’s name. Turning on and running ask first.',
    parameters: Type.Object({
      action: Type.String({
        enum: ['list', 'on', 'off', 'run'],
        enumDescriptions: {
          list: 'Show the routines and whether each is on.',
          on: 'Turn a routine on.',
          off: 'Turn a routine off.',
          run: 'Run a routine now.',
        },
      }),
      name: Type.Optional(Type.String()),
    }),
    async execute({ action, name }) {
      const routines = await import('../schedules/routines.js')
      if (action === 'list')
        return text(
          routines
            .list()
            .map((r) => ({ name: r.id, on: r.enabled, when: r.when, what: clip(r.what || r.title || '', 80) })),
        )
      if (!name) return text({ error: 'say which routine' }, true)
      if (action === 'run') {
        const r = await routines.run(name, { attended: true })
        return text(
          r?.error ? { error: r.error } : { ok: true, ran: name, result: clip(JSON.stringify(r?.result ?? r), 400) },
          !!r?.error,
        )
      }
      const r = routines.save({ id: name, on: action === 'on' })
      return text(r.error ? { error: r.error } : { ok: true, routine: name, on: action === 'on' }, !!r.error)
    },
  }),
]
