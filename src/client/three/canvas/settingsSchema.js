import { st } from './appState.js'
import { LIVE, toggleTheme } from './chatActions.js'
import { ZD } from './demoData.js'
import { modelChoices } from './modelList.js'
import { liveSetSecs } from './settingsSections.js'
import { V } from './shared.js'
import { cap } from './sidebar.js'
import { askThemeChat } from './themeChat.js'
import { applyLook, THEME_NAMES, themeSwatch } from './themes.js'

const OPENROUTER = 'https://openrouter.ai/api/v1'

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
          get: () => (S.cTheme && S.cTheme !== 'zod' ? '' : S.theme || 'auto'),
          set: (v) => {
            S.cTheme = 'zod'
            toggleTheme(v)
            V.persist()
            applyLook()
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
            S.cTheme = v === 'Default' ? 'zod' : v.toLowerCase()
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
          t: 'toggle',
          l: 'Use the wallpaper’s colours',
          d: 'Tint the sidebar, panels and buttons with colours taken from the picture. A colour theme you choose in Theme comes first.',
          get: () => !!S.wallTheme,
          set: (v) => {
            S.wallTheme = v
            V.persist()
            applyLook()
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
          t: 'info',
          l: !LIVE ? 'Demo mode' : st.linked ? `Linked: ${st.model}` : 'Not linked yet',
          d: !LIVE
            ? 'Nothing is linked in the demo.'
            : st.linked
              ? 'Zod is ready to answer.'
              : 'Do step 1 and 2 below. It links by itself.',
        },
        {
          t: 'button',
          l: '1. Get a free key',
          d: 'Opens openrouter.ai/keys. Sign in, press Create key, copy it.',
          label: 'Open',
          fn: () => window.open('https://openrouter.ai/keys', '_blank', 'noopener'),
        },
        {
          t: 'input',
          l: '2. Paste the key',
          d: 'Saved on this computer only.',
          key: 'llmApiKey',
          ph: 'sk-or-…',
          secret: true,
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
          t: 'toggle',
          l: 'Use another provider',
          d: 'Ollama, LM Studio or any OpenAI-compatible address, instead of OpenRouter.',
          get: () => !!st.provAdv || (!!S.llmBaseUrl && S.llmBaseUrl !== OPENROUTER),
          set: (v) => {
            st.provAdv = v
            if (!v) S.llmBaseUrl = OPENROUTER
            V.persist()
          },
        },
        {
          t: 'input',
          l: 'Address',
          d: 'The provider’s OpenAI-compatible address.',
          key: 'llmBaseUrl',
          ph: OPENROUTER,
          show: () => !!st.provAdv || (!!S.llmBaseUrl && S.llmBaseUrl !== OPENROUTER),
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
    look.rows = /** @type {any} */ ([...look.rows, { t: 'sub', l: 'WALLPAPER' }, ...wall.rows])
    secs.splice(secs.indexOf(wall), 1)
  }
  return LIVE ? liveSetSecs(secs) : secs
}
