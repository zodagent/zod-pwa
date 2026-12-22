// ── zod_show: the agent puts a screen of the app in the chat ─────────────────────────────────────────────────────────────────────────────
// Every screen of Zod (wallpapers, settings, themes, routines, connectors, notifications, usage, shortcuts, search, the model, the folder…) is also a block
// the chat can draw in place: a fenced block of that name. The person can press things on it, and the agent can do the same through its own tools (zod_set,
// zod_routine and the rest), so anything the app does can be asked for in words, in the chat that is open. This tool names the block; the agent puts it
// in its answer exactly as it is returned. (The window shows it in the chat that is open, or in a new one from Home.)
import { defineTool, Type } from '../../engine/define.js'

/** screen name -> the block that draws it */
export const SCREENS = {
  wallpapers: 'zod-wallpapers',
  settings: 'zod-tiles',
  themes: 'zod-themes',
  routines: 'zod-routines',
  connectors: 'zod-connectors',
  notifications: 'zod-notifications',
  usage: 'zod-usage',
  shortcuts: 'zod-shortcuts',
  search: 'zod-search',
  context: 'zod-context',
  updates: 'zod-update',
  home: 'zod-home',
  model: 'zod-model',
  folder: 'zod-folder',
}
/** The screen a request is about, when it names one ("show me my wallpapers" -> wallpapers): so asking for a screen never turns into a made-up component or a setting change. */
export function screenFor(request) {
  const t = String(request || '').toLowerCase()
  const words = [
    ['wallpapers', /\b(wallpapers?|backgrounds?)\b/],
    ['themes', /\b(colou?r )?themes?\b/],
    ['routines', /\broutines?\b/],
    ['connectors', /\b(connectors?|mcp servers?)\b/],
    ['notifications', /\b(notifications?|what needs me)\b/],
    ['usage', /\busage\b/],
    ['shortcuts', /\b(keyboard )?shortcuts?\b/],
    ['settings', /\bsettings?\b/],
    ['updates', /\bupdates?\b/],
  ]
  if (!/\b(show|open|see|view|browse|list|go to|take me|display|where)\b/.test(t)) return null
  return words.find(([, re]) => re.test(t))?.[0] || null
}

const SECTION = /^[a-z0-9_-]{1,30}$/

/** The block text for one screen, or an error that says what can be shown. */
export function showBlock({ screen, section } = {}) {
  const name = String(screen || '')
    .toLowerCase()
    .trim()
  if (name === 'settings' && section) {
    if (!SECTION.test(String(section)))
      return { error: 'section is a short name such as theme, chat, wallpaper, language, browser, approvals or model' }
    return {
      block: `\`\`\`zod-settings\n${JSON.stringify({ section: String(section), n: Date.now() })}\n\`\`\``,
      screen: `settings: ${section}`,
    }
  }
  const lang = SCREENS[name]
  if (!lang) return { error: `screen is one of ${Object.keys(SCREENS).join(', ')}` }
  return { block: `\`\`\`${lang}\n${JSON.stringify({ n: Date.now() })}\n\`\`\``, screen: name }
}

/** The block for a screen (the run puts it after the words, so the screen is drawn in the chat and stays there). */
export const openScreen = (a) => showBlock(a)

/** The screen blocks a tool's output holds (zod.app.show, zod_show, zod_ui naming a screen), however deep in the answer: the run puts them after the words, so the screen stays in the chat. */
function blocksIn(out) {
  const found = []
  const walk = (v, depth) => {
    if (depth > 8 || found.length > 4) return
    if (typeof v === 'string') {
      if (
        /^```zod-[a-z]+\n\{.*\}\n```$/s.test(v.trim()) &&
        Object.values(SCREENS).some((l) => v.startsWith(`\`\`\`${l}\n`))
      )
        found.push(v.trim())
      else if (v.length < 20000 && /^[{[]/.test(v.trim())) {
        try {
          walk(JSON.parse(v), depth + 1)
        } catch {
          /* plain text */
        }
      }
    } else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x, depth + 1)
  }
  walk(out, 0)
  return [...new Set(found)]
}

/** What a finished tool put in the chat after the reply: the component zod_ui built, and any screen it showed. (strings are screen blocks; objects are zod-ui components) */
export function uiFrom(name, out) {
  let ui = null
  try {
    if (name === 'zod_ui') ui = JSON.parse(out)?.ui
  } catch {
    /* not a component */
  }
  return [...(ui ? [ui] : []), ...blocksIn(out)]
}
/** Should this be drawn after the words (a screen block the words already hold is not drawn twice)? */
export const stillToShow = (u, words) =>
  !!u && !(typeof u === 'string' && String(words || '').includes(u.split('\n')[0]))
/** The block of text that draws it. */
export const fenceOf = (u, k) =>
  typeof u === 'string' ? `\n\n${u}` : `\n\n\`\`\`zod-ui\n${JSON.stringify({ ...u, n: Date.now() + k })}\n\`\`\``

export const showTools = () => [
  defineTool({
    name: 'zod_show',
    replay: 'safe',
    description: `Show, open or let me see a screen of Zod in this chat: ${Object.keys(SCREENS).join(', ')} (for example "show me my wallpapers", "open the settings", "what routines do I have", "let me see the connectors"). Use this, not zod_set, when the person wants to SEE or browse something rather than change one value. For one group of settings say screen "settings" and a section (theme, chat, wallpaper, language, browser, approvals, model…). It returns a block: put it in your answer exactly as it is, on its own lines, with a sentence before it. The person can press things on it, and you can do the same with your own tools (zod_set for a setting or the wallpaper, zod_routine for a routine) and say what you did.`,
    parameters: Type.Object({
      screen: Type.String({ description: Object.keys(SCREENS).join(', ') }),
      section: Type.Optional(Type.String({ description: 'with screen settings: which group' })),
    }),
    async execute(a) {
      const r = openScreen(a)
      return {
        output: [
          {
            type: /** @type {const} */ ('text'),
            text: JSON.stringify(
              r.error
                ? { error: r.error }
                : {
                    ok: true,
                    screen: r.screen,
                    block: r.block,
                    say: 'Put the block in your answer exactly as it is; it draws the screen in the chat.',
                  },
            ),
          },
        ],
        isError: !!r.error,
      }
    },
  }),
]
