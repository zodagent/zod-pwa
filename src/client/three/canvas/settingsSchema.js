import { projById, projResetScope, st } from './appState.js'
import { LIVE, liveMode, setRight, toast, toggleTheme } from './chatActions.js'
import { ZD } from './demoData.js'
import { modelChoices, modelStatus, refreshModels } from './modelList.js'
import { daemonRows } from './settingsDaemon.js'
import { liveSetSecs } from './settingsSections.js'
import { G, V } from './shared.js'
import { cap } from './sidebar.js'
import { askThemeChat } from './themeChat.js'
import { applyLook, THEME_NAMES, themeSwatch } from './themes.js'
import { setWallTarget, WALL_TARGETS, wallTarget } from './wallDesktop.js'
import { favs, showFavsOnly } from './wallFavs.js'

const OPENROUTER = 'https://openrouter.ai/api/v1'
// where a decision model usually runs on this computer, and what the settings say now
const PLACES = {
  ollama: 'http://127.0.0.1:11434/v1',
  lmstudio: 'http://127.0.0.1:1234/v1',
  llamacpp: 'http://127.0.0.1:8080/v1',
}
const placeOf = (url) => Object.entries(PLACES).find(([, u]) => u === url)?.[0] || 'other'
const decOn = () => !!st.decAdv || !!st.settings.decisionModel || !!st.settings.decisionBaseUrl
const decidesWith = () =>
  st.settings.decisionModel || st.settings.decisionBaseUrl
    ? `Decides with: ${st.settings.decisionModel || 'its default model'}`
    : `Decides with: ${st.settings.llmModel || st.model || 'the linked model'}`

export function setSchema() {
  const S = st.settings,
    set_ = (k) => (v) => {
      S[k] = v
      V.persist()
    }
  const tg = (l, d, k, on = false) => ({ t: 'toggle', l, d, get: () => (on ? S[k] !== false : S[k]), set: set_(k) })
  const scoped = projById(st.scope)
  const secs = [
    ...(scoped
      ? [
          {
            id: 'folder',
            cat: 'FOLDER',
            title: `Settings for ${scoped.name}`,
            tag: 'folder',
            desc: 'This folder has its own copy of every setting, started from the main settings. Chats here use it; the main settings and other folders are not changed.',
            rows: [
              {
                t: 'button',
                l: 'Start again from the main settings',
                d: 'Replace this folder’s settings with a fresh copy of the main ones.',
                label: 'Copy main',
                key: 'fcopy',
                fn: () => {
                  projResetScope()
                  toast(`${scoped.name} now has a copy of the main settings`)
                },
              },
            ],
          },
        ]
      : []),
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
      id: 'chat',
      cat: 'APPEARANCE',
      title: 'Chat',
      tag: 'chat tools expand sections fold',
      desc: 'How the work of a reply is shown in the chat.',
      rows: [
        tg(
          'Expand tool sections',
          'Open the tool list of a reply, and the line that sums a long working session, instead of folded; a click still folds or opens one.',
          'expandSections',
        ),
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
        tg('Show wallpaper', 'Turn the picture on or off.', 'wallOn'),
        {
          t: 'seg',
          l: 'Use as',
          d: 'App: the picture behind Zod. Desktop: the picture behind your whole computer (Zod then shows none of its own). Both: the same picture in each.',
          opts: WALL_TARGETS,
          get: wallTarget,
          set: setWallTarget,
        },
        {
          t: 'button',
          l: 'Browse wallpapers',
          d: 'Pick any picture from the library or add your own. Tap the star on a picture to keep it as a favourite.',
          label: 'Browse',
          fn: () => {
            showFavsOnly(false)
            G.openWall()
          },
        },
        {
          t: 'button',
          l: 'Favourite wallpapers',
          get d() {
            const n = favs().length
            return n
              ? `${n} favourite${n === 1 ? '' : 's'}: open them and pick one.`
              : 'None yet: tap the star on a picture in Browse.'
          },
          label: 'Open favourites',
          fn: () => {
            showFavsOnly(true)
            G.openWall()
          },
        },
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
        {
          t: 'select',
          l: 'Preferred response language',
          d: 'The language the agent writes its replies in',
          opts: ['Automatic (reply in the language I write in)'].concat(ZD.langs.map((l) => l.native || l.name)),
          get: () => S.respLang,
          set: set_('respLang'),
        },
      ],
    },
    {
      id: 'browser',
      cat: 'AGENT',
      title: 'Your browser',
      tag: 'browser chrome extension',
      desc: 'Let the agent work in your own Chrome, logged in as you.',
      rows: [
        tg(
          'Browser control',
          'The agent may use your browser. It asks before anything that changes a page. Only you switch this on.',
          'browserControl',
        ),
        tg(
          'Let other agents change things',
          'Claude Code and other MCP clients (at /mcp on this computer) may run actions that change things, such as opening pages or changing settings. Each one still asks you in Zod first. Reading is always allowed. Only you switch this on.',
          'mcpAllowActions',
        ),
        tg(
          'Computer control',
          'The agent may look at your screen and use your mouse and keyboard, in any app. You are asked once, the first time; switching this off takes that permission back.',
          'computerControl',
          true,
        ),
        {
          t: 'button',
          l: 'Download the extension',
          d: 'The Chrome extension is public: download the zip and its source on GitHub.',
          label: 'Open download',
          fn: () =>
            window.open('https://github.com/zodagent/zod-browser-extension/releases/latest', '_blank', 'noopener'),
        },
        ...daemonRows(),
        {
          t: 'button',
          l: 'Set it up',
          d: 'Ask Zod to install the Chrome extension and guide you through it.',
          label: 'Ask Zod',
          fn: () => {
            setRight(false)
            G.askZod?.(
              'Hey Zod, set up my browser: install the Chrome extension, open Chrome on it for me, and guide me step by step until it shows as connected.',
            )
          },
        },
      ],
    },
    {
      id: 'approvals',
      cat: 'AGENT',
      title: 'You and the agent',
      tag: 'approvals',
      desc: 'What the agent may reach, and which actions ask first.',
      rows: [
        { t: 'sub', l: 'WHAT THE AGENT CAN REACH' },
        {
          t: 'seg',
          l: 'Ask before acting',
          d: 'Ask: every action. Auto: go ahead. Plan: only make a plan.',
          opts: [
            ['Ask', 'Ask'],
            ['Auto', 'Auto'],
            ['Plan', 'Plan'],
          ],
          get: () => st.mode,
          set: (v) => {
            liveMode(v)
          },
        },
        { t: 'sub', l: 'WHO DECIDES' },
        tg('Run without asking', 'Skip every approval. Only turn this on if you trust what you ask it to do.', 'yolo'),
        {
          t: 'seg',
          l: 'Reading and searching',
          d: 'Safe calls: list, read, find, status.',
          opts: [
            ['allow', 'Allow'],
            ['ask', 'Ask me'],
            ['deny', 'Block'],
          ],
          get: () => S.permSafe || 'allow',
          set: (v) => {
            S.permSafe = v
            V.persist()
          },
        },
        {
          t: 'seg',
          l: 'Saving and changing',
          d: 'Calls that create or update something.',
          opts: [
            ['allow', 'Allow'],
            ['ask', 'Ask me'],
            ['deny', 'Block'],
          ],
          get: () => S.permAsk || 'ask',
          set: (v) => {
            S.permAsk = v
            V.persist()
          },
        },
        {
          t: 'seg',
          l: 'Deleting and running',
          d: 'Calls that cannot be undone.',
          opts: [
            ['allow', 'Allow'],
            ['ask', 'Ask me'],
            ['deny', 'Block'],
          ],
          get: () => S.permDangerous || 'ask',
          set: (v) => {
            S.permDangerous = v
            V.persist()
          },
        },
        { t: 'sub', l: 'BEHAVIOUR' },
        {
          t: 'toggle',
          l: 'Sound effects',
          d: 'A soft tone when work finishes or a routine runs.',
          get: () => S.sound !== false,
          set: set_('sound'),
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
          l: 'Model',
          d: 'The model name your provider serves, for example openrouter/free.',
          key: 'llmModel',
          ph: 'openrouter/free',
          show: () => st.linked && !modelChoices().length, // with the provider's list, the choice below replaces this field
        },
        {
          t: 'select',
          l: 'Model',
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
          show: () => st.linked && modelChoices().length > 0,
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
    {
      id: 'decision',
      cat: 'MODELS',
      title: 'Decision model',
      desc: 'The small model that decides what Zod does next. The Model writes the words and programs.',
      tag: 'decision model small local ollama lm studio llama.cpp tool calling',
      rows: [
        {
          t: 'info',
          l: !LIVE ? 'Demo mode' : decidesWith(),
          d: !LIVE
            ? 'Nothing is linked in the demo.'
            : S.decisionModel || S.decisionBaseUrl
              ? 'If it cannot be reached, the Model above decides instead.'
              : 'Nothing is set here, so the Model above decides. A small local model is faster and keeps the work on this computer.',
        },
        {
          t: 'toggle',
          l: 'Use a separate decision model',
          d: 'A small model on this computer (Ollama, LM Studio, llama.cpp) or any other OpenAI-compatible address.',
          get: () => !!st.decAdv || !!S.decisionModel || !!S.decisionBaseUrl,
          set: (v) => {
            st.decAdv = v
            if (!v) {
              S.decisionModel = ''
              S.decisionBaseUrl = ''
              S.decisionApiKey = ''
            }
            V.persist()
          },
        },
        {
          t: 'seg',
          l: 'Where it runs',
          d: 'Pick one and the address is filled in. You can change it below.',
          opts: [
            ['ollama', 'Ollama'],
            ['lmstudio', 'LM Studio'],
            ['llamacpp', 'llama.cpp'],
            ['other', 'Other'],
          ],
          get: () => placeOf(S.decisionBaseUrl),
          set: (v) => {
            if (v !== 'other') S.decisionBaseUrl = PLACES[v]
            else if (placeOf(S.decisionBaseUrl) !== 'other') S.decisionBaseUrl = ''
            V.persist()
          },
          show: () => decOn(),
        },
        {
          t: 'input',
          l: 'Address',
          d: 'The OpenAI-compatible address of the decision model.',
          key: 'decisionBaseUrl',
          ph: PLACES.ollama,
          show: () => decOn(),
        },
        {
          t: 'input',
          l: 'Key',
          d: 'Only if the address needs one. A local server does not. Saved on this computer only.',
          key: 'decisionApiKey',
          ph: 'none',
          secret: true,
          show: () => decOn(),
        },
        {
          t: 'input',
          l: 'Model',
          d: 'For example typesafe/jev-1.16 on OpenRouter, or qwen2.5:1.5b on Ollama. Fill in the key or address and the list appears.',
          key: 'decisionModel',
          ph: 'typesafe/jev-1.16',
          show: () => decOn() && !modelChoices('decision').length,
        },
        {
          t: 'select',
          l: 'Model',
          d: 'Decisions models first, then the rest. Type to search or enter your own.',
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
          show: () => decOn() && modelChoices('decision').length > 0,
        },
        {
          t: 'button',
          l: 'Test the connection',
          get d() {
            const m = modelStatus('decision')
            const b = st.decBench
            if (b?.running) return 'Judging the model on 23 decisions…'
            if (b?.accuracy != null)
              return `${b.model} (${b.api === 'decisions' ? 'Decisions API' : 'chat'}): ${b.accuracy}% right, ${b.unusable}% unusable, ${b.p50} ms a decision (slowest ${b.p95} ms).`
            if (b?.error) return `Could not judge it: ${b.error}`
            return m.state === 'ok'
              ? `Reached it: ${m.count} model${m.count === 1 ? '' : 's'} on offer.`
              : m.state === 'error'
                ? `Could not reach it${m.err ? `: ${m.err}` : ''}.`
                : m.state === 'loading'
                  ? 'Asking it for its models...'
                  : 'Asks the address for the models it serves.'
          },
          label: 'Test',
          fn: async () => {
            // asks the address for its models, then judges the model on 23 decisions with the saved key: how often it is right and how fast
            refreshModels('decision')
            st.decBench = { running: true }
            V.persist()
            try {
              const r = await G.LIVE.benchmark()
              st.decBench = r?.ok
                ? { model: r.model, api: r.api, accuracy: r.accuracy, unusable: r.unusable, p50: r.p50, p95: r.p95 }
                : { error: r?.error || 'It did not answer.' }
            } catch (_e) {
              st.decBench = { error: 'I could not reach my server.' }
            }
            toast(
              st.decBench.error ||
                `${st.decBench.model}: ${st.decBench.accuracy}% right, ${st.decBench.p50} ms a decision`,
            )
            V.persist()
          },
          show: () => decOn(),
        },
      ],
    },
    { id: 'gitbackup', cat: 'DATA', title: 'Git backup', tag: 'git backup github repository', rows: [] },
  ]
  return LIVE ? liveSetSecs(secs) : secs
}
