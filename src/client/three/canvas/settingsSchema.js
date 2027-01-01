import { st } from './appState.js'
import { LIVE, toggleTheme } from './chatActions.js'
import { relayWord } from './daemonNeeded.js'
import { ZD } from './demoData.js'
import { modelChoices } from './modelList.js'
import { accessToken, downloadBackup, restoreBackup, secretText, setDaemonPassword } from './settingsBackup.js'
import { liveSetSecs } from './settingsSections.js'
import { G, V } from './shared.js'
import { cap } from './sidebar.js'
import { askThemeChat } from './themeChat.js'
import { applyLook, THEME_NAMES, themeSwatch } from './themes.js'

const OPENROUTER = 'https://openrouter.ai/api/v1'
// ready-made providers: each is an OpenAI-compatible address; picking one fills the address in below
const PROVIDERS = [
  ['OpenRouter', OPENROUTER],
  ['OpenAI', 'https://api.openai.com/v1'],
  ['DeepSeek', 'https://api.deepseek.com/v1'],
  ['Groq', 'https://api.groq.com/openai/v1'],
  ['Ollama (this computer)', 'http://127.0.0.1:11434/v1'],
]
const providerOf = (url) => PROVIDERS.find(([, u]) => u === (url || OPENROUTER))?.[0] || 'Other'

export function setSchema() {
  const S = st.settings,
    set_ = (k) => (v) => {
      S[k] = v
      V.persist()
    }
  const secs = [
    {
      id: 'theme',
      cat: 'APPEARANCE',
      title: 'Theme',
      tag: 'theme',
      rows: [
        {
          t: 'seg',
          l: 'Appearance',
          d: 'Dark, light, or follow your system.',
          opts: [
            ['dark', 'Dark'],
            ['light', 'Light'],
            ['auto', 'Auto'],
          ],
          get: () => S.theme || 'auto',
          set: (v) => {
            // with a wallpaper theme on, switching Dark / Light / Auto swaps its variant; otherwise the mode choice returns to Zod's own look
            if (!G.wallAppearance?.(v)) {
              S.cTheme = 'zod'
              toggleTheme(v)
            }
            V.persist()
          },
        },
        {
          t: 'select',
          l: 'Color theme',
          d: 'Keep Zod’s own look or pick a color theme.',
          get opts() {
            return ['Default', ...(S.customTheme ? ['Custom'] : [])]
              .concat(THEME_NAMES.filter((n) => !['light', 'dark', 'custom'].includes(n)).map(cap))
              .concat(['Ask Zod to make one…'])
          },
          swatch: themeSwatch,
          wide: true,
          get: () => (S.cTheme && S.cTheme !== 'zod' ? cap(S.cTheme) : 'Default'),
          set: (v) => {
            if (v.startsWith('Ask Zod')) return askThemeChat()
            const key = v === 'Default' ? 'zod' : v.toLowerCase()
            // choosing a colour theme by hand turns wallpaper auto-matching off; Custom is the wallpaper's own pair
            if (key === 'custom') {
              S.wallAuto = true
              S.cTheme = 'custom'
            } else {
              S.wallAuto = false
              S.cTheme = key
            }
            V.persist()
            applyLook()
          },
        },
      ],
    },

    {
      id: 'wallpaper',
      cat: 'APPEARANCE',
      title: 'Wallpaper',
      tag: 'wallpaper',
      desc: 'Pictures come from WallWidgy. Your choice is kept in this browser.',
      rows: [
        { t: 'preview' },
        {
          t: 'slider',
          l: 'Blur',
          d: 'How soft the picture behind Zod is. 0 is the picture as it is; 1 is fully blurred.',
          min: 0,
          max: 1,
          step: 0.05,
          obj: S,
          key: 'bgBlur',
          get: () => S.bgBlur || 0,
          set: (v) => {
            S.bgBlur = v
            V.persist()
          },
        },
      ],
    },
    {
      id: 'language',
      cat: 'GENERAL',
      title: 'Language',
      tag: 'language',
      rows: [
        {
          t: 'select',
          l: 'Language',
          d: 'The language Zod is shown in. Other languages are translated by your linked model the first time you use them',
          opts: ['Automatic (browser)'].concat(ZD.langs.map((l) => l.native || l.name)),
          get: () => S.lang,
          set: set_('lang'),
        },
      ],
    },
    {
      id: 'provider',
      cat: 'MODELS',
      title: 'Model',
      tag: 'provider model key',
      rows: [
        {
          t: 'select',
          l: 'Provider',
          d: 'Pick one and its address is filled in, or choose Other and type your own below.',
          opts: [...PROVIDERS.map(([n]) => n), 'Other'],
          get: () => providerOf(S.llmBaseUrl),
          set: (v) => {
            const hit = PROVIDERS.find(([n]) => n === v)
            if (hit) S.llmBaseUrl = hit[1]
            else if (providerOf(S.llmBaseUrl) !== 'Other') S.llmBaseUrl = 'https://' // Other: type the address in the field below
            V.persist()
          },
        },
        {
          t: 'input',
          l: 'API address',
          d: 'The OpenAI-compatible address (ends in /v1).',
          key: 'llmBaseUrl',
          ph: OPENROUTER,
          // picking OpenRouter (or the built-in default) means the address is its URL even before the field is typed in
          get: () => S.llmBaseUrl || OPENROUTER,
          initial: () => S.llmBaseUrl || OPENROUTER,
        },
        {
          t: 'input',
          l: 'Key',
          d: 'One key for the chat model and the decision model, kept by the daemon. It shows as dots; the eye shows it.',
          key: 'llmApiKey',
          ph: 'Paste your key',
          secret: true,
          prefill: () => secretText('llmApiKey'),
        },
        {
          t: 'input',
          l: 'Chat model',
          d: 'The model name your provider serves, for example openrouter/free.',
          key: 'llmModel',
          ph: 'openrouter/free',
          show: () => !modelChoices().length, // with the provider's list, the choice below replaces this field
        },
        {
          t: 'select',
          l: 'Chat model',
          d: 'Free ones first. Type to search or enter your own.',
          get opts() {
            return modelChoices()
          },
          custom: true,
          key: 'llmModel', // in the chat a long list is a field to type the name in
          wide: true,
          cap: 6,
          get: () => S.llmModel || 'openrouter/free',
          set: (v) => {
            S.llmModel = v
            V.persist()
          },
          show: () => modelChoices().length > 0,
        },
        {
          t: 'input',
          l: 'Decision model',
          d: 'The model name, for example typesafe/jev-1.16.',
          key: 'decisionModel',
          ph: 'typesafe/jev-1.16',
          show: () => !modelChoices('decision').length,
        },
        {
          t: 'select',
          l: 'Decision model',
          d: 'Picks what Zod does next. Type to search or enter your own.',
          get opts() {
            return modelChoices('decision')
          },
          custom: true,
          key: 'decisionModel',
          wide: true,
          cap: 6,
          get: () => S.decisionModel || '',
          set: (v) => {
            S.decisionModel = v
            V.persist()
          },
          show: () => modelChoices('decision').length > 0,
        },
      ],
    },
    {
      id: 'access',
      cat: 'DATA',
      title: 'Access',
      tag: 'password token access daemon',
      rows: [
        {
          t: 'input',
          l: 'Access token',
          d: 'This browser’s key to the daemon. Anyone with it can use your daemon: do not share it.',
          secret: true,
          ph: 'Not paired',
          prefill: () => accessToken(),
          apply: () => {},
        },
        {
          t: 'input',
          l: 'Daemon password',
          d: 'Type a new one (12 characters or more) and press Enter. The daemon keeps only a scrambled copy, so the current one cannot be shown.',
          secret: true,
          ph: 'New password, then Enter',
          apply: (t) => setDaemonPassword(t),
        },
      ],
    },
    {
      id: 'backup',
      cat: 'DATA',
      title: 'Backup',
      tag: 'backup restore download export file',
      rows: [
        {
          t: 'button',
          l: 'Backup',
          d: `Save everything to one file on this computer: chats, notes, ${relayWord('relays', 'routines')}, settings, pictures, keys and tokens. Keep the file private.`,
          label: 'Download',
          fn: downloadBackup,
        },
        {
          t: 'button',
          l: 'Restore',
          d: 'Put everything in a backup file back, keys included. It replaces what has the same name.',
          label: 'Choose file',
          fn: restoreBackup,
        },
      ],
    },
  ]
  // one page for how Zod looks: the theme, then the wallpaper under its own heading
  const look = secs.find((x) => x.id === 'theme'),
    wall = secs.find((x) => x.id === 'wallpaper')
  if (look && wall) {
    look.title = 'Theme and wallpaper'
    look.desc =
      'Colours, light or dark, and the picture behind Zod. Pictures come from WallWidgy and your choice is kept in this browser.'
    look.tag = `${look.tag} ${wall.tag}`
    look.rows = /** @type {any} */ ([...look.rows, ...wall.rows])
    secs.splice(secs.indexOf(wall), 1)
  }
  return LIVE ? liveSetSecs(secs) : secs
}
