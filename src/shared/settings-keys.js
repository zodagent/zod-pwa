// The settings the agent may read and change by name: key -> what it is, and what values it takes. Keys and tokens are not here (the agent never sees or sets them),
// and the ones that loosen what the agent may do are `guard`: the agent asks the person before it changes one (or does not, see chat.js).
//  type: 'bool' | 'enum' | 'text' | 'number'
export const SETTING_KEYS = {
  appearance: {
    type: 'enum',
    values: ['dark', 'light', 'auto'],
    about: "Zod's look: dark, light, or follow the system. Also drops a custom colour theme.",
    also: { colorTheme: 'default' },
  },
  colorTheme: { def: 'default', type: 'text', about: 'A named colour theme ("default" is Zod\'s own).' },
  wallOn: { def: true, type: 'bool', about: 'Show the wallpaper.' },
  sound: { def: true, type: 'bool', about: 'Sound effects.' },
  openDetails: {
    def: false,
    type: 'bool',
    about: 'Show the details of tool calls and thinking open instead of folded (they are folded until you open them).',
  },
  codeFont: { def: 13, type: 'number', min: 10, max: 24, about: 'Code font size.' },
  lang: { def: 'en', type: 'text', about: 'The language of the app, as a code such as en, de, ar.' },
  respLang: { def: '', type: 'text', about: 'The language the agent answers in ("" for the language you write in).' },
  planMode: { def: false, type: 'bool', about: 'Plan mode: the agent describes what it would do and uses no tools.' },
  yolo: { def: false, type: 'bool', guard: true, about: 'Auto mode: run without asking.' },
  permSafe: {
    def: 'allow',
    type: 'enum',
    values: ['allow', 'ask', 'deny'],
    guard: true,
    about: 'What looking-only tools may do.',
  },
  permAsk: {
    type: 'enum',
    values: ['allow', 'ask', 'deny'],
    guard: true,
    about: 'What tools that change something may do.',
  },
  permDangerous: {
    type: 'enum',
    values: ['allow', 'ask', 'deny'],
    guard: true,
    about: 'What dangerous commands may do.',
  },
  modelInCharge: {
    def: false,
    type: 'bool',
    about:
      'Let the small learned model end a run when it judges the work finished or hopeless, or hand a step to the chat model when unsure (off: only the rules and the decision model do).',
  },
  modelCanEnd: {
    def: false,
    type: 'bool',
    about:
      'With "model in charge" on, also let the model end a run it judges finished or hopeless (off: it may only hand a step to the chat model).',
  },
  modelRunsSteps: {
    def: false,
    type: 'bool',
    about:
      'With "model in charge" on, let the small model also order a retry of a failed looking-only step, a short wait when the provider slows down, a switch to the fallback model, and a call to a stronger model. Each is checked in code first; permissions, approvals and the budget still apply. Experimental.',
  },
  modelCanReplay: {
    def: false,
    type: 'bool',
    about:
      'With "model in charge" on, let the small model replay what worked for a request you made before: it repeats the same looking-only calls, with the arguments kept on this device, without asking the decision model or the chat model (off: every step is chosen afresh). Experimental.',
  },
  modelCanRender: {
    def: false,
    type: 'bool',
    about:
      'With "model in charge" on, let the small model put a reply together from the results of tools that only look (the app\'s own, never text from a page or a file) instead of asking the chat model to write it. Experimental.',
  },
  modelCanReuse: {
    def: false,
    type: 'bool',
    about:
      'With "model in charge" on, let the small model reuse the earlier result of a looking-only tool instead of asking the chat model to draft and run the call again; when unsure it asks the decision model (off: the call is always made). Experimental: only simulated so far.',
  },
  blindShadow: {
    def: false,
    type: 'bool',
    guard: true,
    about:
      'Run the blind controller, a small model downloaded from github.com/zodagent/zod-blind-controller, beside the agent in shadow: it records what it would have ordered and never acts (off: nothing is downloaded or run).',
  },
  traces: {
    def: true,
    type: 'bool',
    about:
      'Keep numeric notes (no text) of how the agent decided, on this device only, so small helpers can be checked against real runs.',
  },
  planReuse: {
    def: true,
    type: 'bool',
    about: 'Reuse a plan that worked for the same job (off: every job is planned afresh).',
  },
  runSeconds: {
    type: 'number',
    min: 20,
    max: 3600,
    about: 'How long one run may go on, in seconds, before it stops and says what is left.',
  },
  runModelCalls: {
    type: 'number',
    min: 4,
    max: 1000,
    about: 'How many model requests (what a run costs) one run may make.',
  },
  runSteps: {
    type: 'number',
    min: 1,
    max: 200,
    about: 'The most steps one run may take (a backstop; it normally ends when it is done).',
  },
  workFolder: { def: '', type: 'text', about: 'The folder the agent works in.' },
  backupFolder: { def: '', type: 'text', about: 'The folder the backup goes to.' },
  contextWindow: {
    type: 'number',
    min: 4000,
    max: 2000000,
    about: "How many tokens of chat the model is given (0 for the model's own).",
  },
  llmModel: { def: '', type: 'text', about: 'The chat model.' },
  llmBaseUrl: { def: '', type: 'text', about: 'The chat model provider address (OpenAI-compatible).' },
  llmFallbackModel: {
    type: 'text',
    about: 'A second chat model (same provider) used when the chat model is rate limited or not answering.',
  },
  decisionModel: { def: '', type: 'text', about: 'The decision model.' },
  decisionBaseUrl: { def: '', type: 'text', about: 'The decision model provider address.' },
  decisionExtract: {
    type: 'bool',
    about:
      'Let the decision model read the arguments of a tool off your request (off: the chat model writes them all).',
  },
  decisionOff: { def: false, type: 'bool', about: 'Turn the default decision model (Jev on OpenRouter) off.' },
}

/** Whether a change loosens what the agent may do: Auto on, or a permission set to allow. */
/** The value a setting has until it is set. */
export const defaultOf = (key) => SETTING_KEYS[key]?.def

export const loosens = (key, value) => !!SETTING_KEYS[key]?.guard && (value === true || value === 'allow')

/** The value as the setting takes it, or { error }. */
export function checkSetting(key, value) {
  const k = SETTING_KEYS[key]
  if (!k) return { error: `no setting "${key}": ${Object.keys(SETTING_KEYS).join(', ')}` }
  if (k.type === 'bool') {
    if (value === true || value === 'true' || value === 'on') return { value: true }
    if (value === false || value === 'false' || value === 'off') return { value: false }
    return { error: `${key} is on or off` }
  }
  if (k.type === 'enum')
    return k.values.includes(String(value))
      ? { value: String(value) }
      : { error: `${key} is one of ${k.values.join(', ')}` }
  if (k.type === 'number') {
    const n = Number(value)
    return Number.isFinite(n) && n >= k.min && n <= k.max
      ? { value: n }
      : { error: `${key} is a number from ${k.min} to ${k.max}` }
  }
  return typeof value === 'string' && value.length <= 300 ? { value } : { error: `${key} is short text` }
}
