// Every setting the Settings page offers, in the words of workspace/settings.json: its key, what values it takes, its default and what it does. This
// is the one list: the environment gets it as SETTINGS.md (a mirror made when Zod starts), so an agent can see every option and set it by editing the
// file. A test checks the Settings page against it, so a new setting cannot be added without being listed here.
import { PERSON_ONLY_SETTINGS } from './person-only.js'
import { THEME_SENTENCES as THEMES } from './theme-sentences.js'

const bool = (key, label, what, def = false) => ({ key, kind: 'bool', label, what, default: def })
const choice = (key, label, values, what, def) => ({ key, kind: 'choice', label, values, what, default: def })

export const SETTINGS = [
  choice('appearance', 'Mode', ['light', 'dark', 'auto'], 'Light, dark, or follow the system.', 'auto'),
  choice(
    'colorTheme',
    'Color theme',
    ['default', ...THEMES],
    'Zod\u2019s own colors (default), or one of the built-in themes: each is a sentence, and the sentence is its name (for example "calm forest at night"). Use the nearest valid one.',
    'default',
  ),
  bool('wallOn', 'Show wallpaper', 'The picture behind the app, on or off.', true),
  choice(
    'wallTarget',
    'Wallpaper use',
    ['app', 'desktop', 'both'],
    'Where the wallpaper shows: app (behind Zod only), desktop (the computer\u2019s own desktop picture; Zod shows none of its own) or both. Both is the default. Choosing desktop or both sets the desktop picture to the wallpaper that is showing now, and again each time a new one is picked.',
    'both',
  ),
  bool(
    'wallTheme',
    'Use the wallpaper\u2019s colours',
    'Tint the sidebar, panels and buttons from the picture. A color theme comes first.',
  ),
  {
    key: 'wallUrl',
    kind: 'text',
    label: 'Wallpaper',
    what: 'The picture\u2019s address or ./wallpapers/<name>. Empty on the first run: a random picture from the wallpaper service is chosen and kept.',
    default: '',
  },
  {
    key: 'lang',
    kind: 'text',
    label: 'Language',
    what: 'The language Zod is shown in (a language name), or Automatic (browser).',
    default: 'Automatic (browser)',
  },
  {
    key: 'respLang',
    kind: 'text',
    label: 'Preferred response language',
    what: 'The language the agent writes in, or Automatic (reply in the language I write in).',
    default: 'Automatic (reply in the language I write in)',
  },
  bool('yolo', 'Run without asking', 'Skip every approval.'),
  bool('planMode', 'Plan only', 'The agent only makes a plan.'),
  choice(
    'permSafe',
    'Reading and searching',
    ['allow', 'ask', 'deny'],
    'Safe calls: list, read, find, status.',
    'allow',
  ),
  choice('permAsk', 'Saving and changing', ['allow', 'ask', 'deny'], 'Calls that create or update something.', 'ask'),
  choice('permDangerous', 'Deleting and running', ['allow', 'ask', 'deny'], 'Calls that cannot be undone.', 'ask'),
  bool(
    'gitAutoSync',
    'Back up to Git automatically',
    'When a Git repository is linked, back up to it in the background whenever something changed.',
    true,
  ),
  bool(
    'expandSections',
    'Expand tool sections',
    'Open the tool list of a reply and the summary line of a long working session straight away instead of folded.',
  ),
  bool('sound', 'Sound effects', 'A soft tone when work finishes or a routine runs.', true),
  {
    key: 'llmModel',
    kind: 'text',
    label: 'Model',
    what: 'The model name your provider serves, for example openrouter/free.',
    default: '',
  },
  {
    key: 'llmBaseUrl',
    kind: 'text',
    label: 'Base URL',
    what: 'An OpenAI-compatible address: OpenRouter, Ollama, LM Studio.',
    default: 'https://openrouter.ai/api/v1',
  },
  {
    key: 'decisionModel',
    kind: 'text',
    label: 'Decision model',
    what: 'The small model that decides what Zod does next (an OpenAI-compatible name, for example a local one on Ollama or llama.cpp). Empty: the Model above is asked the same questions.',
    default: '',
  },
  {
    key: 'decisionApi',
    kind: 'choice',
    values: ['auto', 'decisions', 'chat'],
    label: 'Decision model API',
    what: 'How the decision model is asked: decisions (typed questions with probabilities: typesafe/jev, liquid/d1, perplexity/pplx-decider...), chat (a tool-calling chat model), or auto (the provider says which).',
    default: 'auto',
  },
  {
    key: 'decisionThreshold',
    kind: 'number',
    min: 0,
    max: 1,
    label: 'Decision confidence floor',
    what: 'A decisions model answers with probabilities. Below this the person is asked instead of a guess acted on. 0 turns it off.',
    default: 0,
  },
  {
    key: 'decisionWriterFast',
    kind: 'text',
    label: 'Fast writer model',
    what: 'Writes simple replies and plain arguments when the decision model judges the request easy. Empty: the writer below.',
    default: '',
  },
  {
    key: 'decisionWriterStrong',
    kind: 'text',
    label: 'Strong writer model',
    what: 'Writes hard answers and programs when the decision model judges the request needs careful reasoning. Empty: the writer below.',
    default: '',
  },
  {
    key: 'decisionWriter',
    kind: 'text',
    label: 'Writer model',
    what: 'The chat model that writes words and programs when the Model above only answers on the Decisions API. Empty: the free router on OpenRouter.',
    default: '',
  },
  {
    key: 'decisionApiKey',
    kind: 'text',
    label: 'Decision model key',
    what: 'The key for the decision model address, if it needs one (a local server does not). Saved on this computer only.',
    default: '',
  },
  {
    key: 'decisionBaseUrl',
    kind: 'text',
    label: 'Decision model address',
    what: 'Where the decision model runs, for example http://127.0.0.1:11434/v1. Empty: the Base URL above.',
    default: '',
  },
].map((s) => ({ ...s, personOnly: PERSON_ONLY_SETTINGS.has(s.key) }))

const show = (v) => (typeof v === 'string' ? v : JSON.stringify(v))

/** SETTINGS.md: every setting, what it takes and does, for any agent that opens the environment. */
export function settingsMarkdown() {
  const rows = SETTINGS.map((s) => {
    const takes =
      s.kind === 'bool'
        ? 'true | false'
        : s.kind === 'choice'
          ? s.values.map(show).join(' | ')
          : s.kind === 'number'
            ? `${s.min} to ${s.max}`
            : 'text'
    return `- \`${s.key}\` (${s.label}): ${takes}; default ${show(s.default)}. ${s.what}${s.personOnly ? ' **Only the person changes this one**, in Settings: it widens what the agent may do.' : ''}`
  })
  return `# Settings\n\nThese are all the options in \`workspace/settings.json\` (one JSON object; a key that is missing has its default). Edit the file and the window changes at once. The model key is not here: it is kept outside this folder and only the person sets it.\n\n${rows.join('\n')}\n`
}

const distance = (a, b) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  return d[a.length][b.length]
}

/** What is wrong with a settings object, or '' when every listed setting in it has a value it can take. A message names the allowed values and the nearest one. */
export function settingsProblem(next) {
  for (const s of SETTINGS) {
    if (!(s.key in next)) continue
    const v = next[s.key]
    if (s.key === 'colorTheme' && v === 'custom') continue // the colours a person made themselves: the app writes it, so it must never stop another setting from being changed
    if (s.kind === 'bool' && typeof v !== 'boolean') return `${s.key} must be true or false, not ${JSON.stringify(v)}`
    if (s.kind === 'text' && typeof v !== 'string') return `${s.key} must be text, not ${JSON.stringify(v)}`
    if (s.kind === 'number' && !(typeof v === 'number' && v >= s.min && v <= s.max))
      return `${s.key} must be a number from ${s.min} to ${s.max}, not ${JSON.stringify(v)}`
    if (s.kind === 'choice' && !s.values.some((x) => String(x) === String(v))) {
      const near = s.values.map(String).sort((a, b) => distance(String(v), a) - distance(String(v), b))[0]
      return `${s.key} cannot be ${JSON.stringify(v)}: use one of ${s.values.map(show).join(', ')}${near ? ` (nearest: ${near})` : ''}. SETTINGS.md lists every option.`
    }
  }
  return ''
}
