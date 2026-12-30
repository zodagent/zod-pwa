// What the setup screen says for what the daemon reports and for this machine: pure (no drawing, no network), so it can be tested. splashGate.js draws it.
import { ARCH_WORDS, detectEnv, installCommand, OS_WORDS } from './canvas/daemonSetup.js'

export const MIN_API = 3 // the daemon's control API level this page was written for (status.apiLevel); an older daemon works, with less, and the gate says to update it

const SHELL = { windows: 'Open PowerShell', mac: 'Open Terminal', linux: 'Open a terminal' }

/** "Linux (x86-64)" for the machine the daemon runs on, from what it says; '' when it does not say. */
function machineOf(j) {
  if (!j?.os) return ''
  const arch = ARCH_WORDS[j.arch] || j.arch
  return `${OS_WORDS[j.os] || j.os}${arch ? ` (${arch})` : ''}`
}

const daemonStep = (j, env, o, command, machine, old) => {
  const running = !!j.running
  const version = [j.version && `v${j.version}`, machine].filter(Boolean).join(' · ')
  const stale = old ? ' Older than this page: zod-daemon update.' : ''
  if (j.remote) {
    return running
      ? {
          id: 'daemon',
          title: 'Daemon on another computer',
          detail: `${j.remote}${version ? ` · ${version}` : ''}${stale}`,
          state: 'done',
        }
      : {
          id: 'daemon',
          title: 'The other computer is not answering',
          detail: j.remote,
          state: 'now',
          action: { id: 'unlink', label: 'Use this computer instead' },
        }
  }
  if (running) return { id: 'daemon', title: 'Daemon running', detail: `${version}${stale}`, state: 'done' }
  if (o.lost)
    return { id: 'daemon', title: 'Start the daemon', detail: '', state: 'now', cmd: 'zod-daemon start', alt: command }
  return {
    id: 'daemon',
    title: 'Install the daemon',
    detail: `${SHELL[env.os] || 'Open a terminal'} and paste:`,
    state: 'now',
    cmd: command,
  }
}

const loginStep = (j, running, paired) => ({
  id: 'login',
  title: paired ? 'Logged in' : 'Log in',
  detail: paired
    ? 'This browser is paired with the daemon.'
    : !running
      ? ''
      : j.password
        ? 'Your daemon password.'
        : 'The pairing code (zod-daemon open prints a link that logs in for you).',
  state: paired ? 'done' : running ? 'now' : 'wait',
  ...(!paired && running ? { field: 'login' } : {}),
})

const passwordStep = (j, paired, o) => {
  const set = j.password === true // an older daemon does not say: it is not asked for one
  const unknown = j.password === undefined
  const skipped = !!o.skipped?.password
  const ok = set || unknown || skipped
  return {
    id: 'password',
    title: set ? 'Password saved' : 'Set a password',
    detail: set
      ? 'Kept by the daemon, not in this browser.'
      : !paired
        ? ''
        : skipped
          ? 'Skipped.'
          : 'At least 12 characters. It keeps your chats yours from other computers.',
    state: !paired ? (set ? 'done' : 'wait') : ok ? 'done' : 'now',
    ...(!ok && paired ? { field: 'password' } : {}),
  }
}

function extensionDetail(j, env, o, paired, ext) {
  if (ext) return `${j.extension?.name || 'Chrome'} ${j.extension?.version || ''}`.trim()
  if (o.noExt) return 'Skipped.'
  if (!paired) return ''
  if (j.remote) return "Add it in the browser on the daemon's computer."
  if (env.chromium)
    return 'Lets Zod use your own browser. Opens its extensions page: Developer mode, Load unpacked, paste.'
  return `Needs Chrome, Edge or Brave${env.browser === 'other' ? '' : ` (this is ${env.browser})`}.`
}

const extensionStep = (j, env, o, paired, ext) => {
  const ok = ext || !!o.noExt || !!o.skipped?.extension
  const can = !ok && paired && (env.chromium || !!j.remote)
  return {
    id: 'extension',
    title: ext ? 'Extension connected' : 'Add the extension',
    detail: extensionDetail(j, env, { ...o, noExt: o.noExt || o.skipped?.extension }, paired, ext),
    state: ok ? 'done' : paired ? 'now' : 'wait',
    ...(!ok && paired && o.mayLeave ? { skip: 'extension' } : {}),
    ...(can ? { action: { id: 'extension', label: 'Set up the extension' } } : {}),
  }
}

/** "openrouter.ai" for "https://openrouter.ai/api/v1": which provider a model is on. */
const hostOf = (base) => {
  try {
    return base ? new URL(base).host : ''
  } catch {
    return ''
  }
}
const joinDot = (...parts) => parts.filter(Boolean).join(' · ')

const KEY_HELP =
  'It writes the words. Pick a provider and paste its key (a free OpenRouter key works, openrouter.ai/keys).'
const DEC_HELP =
  "It chooses each step, the chat model only writes the words. Search the provider's models and pick one."
/** What a model row says: its name when it is connected, else (once logged in) that it was put off, or how to connect it. */
const modelDetail = (model, paired, skipped, help) =>
  model?.ready ? joinDot(String(model.name || ''), hostOf(model.base)) : !paired ? '' : skipped ? 'Skipped.' : help

const chatStep = (m, paired, skipped) => {
  const ready = !!m?.chat?.ready
  const ok = !m || ready || skipped
  return {
    id: 'chat',
    title: ready ? 'Chat model connected' : 'Connect a chat model',
    detail: modelDetail(m?.chat, paired, skipped, KEY_HELP),
    state: !paired ? 'wait' : ok ? 'done' : 'now',
    ...(!ok && paired ? { provider: true } : {}),
    ...(ready ? { pick: 'chat' } : {}),
  }
}

// the decision model is the base of Zod: with a provider key it is on (jev on OpenRouter, by itself); on another provider it is chosen here from the list, and Later puts it off.
// A daemon that does not say (an older agent) is taken as done.
function decisionStep(m, paired, skipped, chatDone) {
  const d = m?.decision
  if (!d) return { id: 'decision', title: 'Decision model', detail: '', state: paired ? 'done' : 'wait' } // an older daemon does not say
  const connected = !!d.ready
  const done = connected || !!d.off || skipped
  return {
    id: 'decision',
    title: decisionTitle(d),
    detail: decisionDetail(d, paired, skipped),
    state: !paired ? 'wait' : done ? 'done' : chatDone ? 'now' : 'wait',
    ...(paired && chatDone && !d.off ? { pick: 'decision', openPick: !done } : {}),
  }
}

const decisionTitle = (d) =>
  d.ready ? 'Decision model connected' : d.off ? 'Decision model off' : 'Choose a decision model'
function decisionDetail(d, paired, skipped) {
  if (d.ready) return joinDot(String(d.name || ''), hostOf(d.base))
  if (d.off) return 'Turned off in Settings.'
  return !paired ? '' : skipped ? 'Skipped.' : DEC_HELP
}

/** The models: one provider and key link the chat model, and the decision model uses them too. `j.models` is what the daemon's agent says; a daemon that does not say is taken as done. */
function modelSteps(j, paired, o) {
  const skipped = !!o.skipped?.model
  const chat = chatStep(j.models, paired, skipped)
  return [chat, decisionStep(j.models, paired, skipped, chat.state === 'done')]
}

/** The daemon's agent (the hub it runs): ready, still starting (it may be fetching its runtime once), or missing because the daemon is older than this page. */
const agentStep = (j, paired) => {
  const h = j.hub // undefined: a daemon that does not say, taken as ready
  if (!paired) return { id: 'agent', title: 'Agent', detail: '', state: 'wait' }
  if (h === 'old')
    return {
      id: 'agent',
      title: 'Update the daemon',
      detail: 'It is older than this page and cannot run the agent yet.',
      state: 'now',
      cmd: 'zod-daemon update',
    }
  if (h === 'starting' || h === 'down')
    return {
      id: 'agent',
      title: 'Starting the agent',
      detail: 'The daemon is starting it (the first time it fetches its runtime). This page opens by itself.',
      state: 'now',
    }
  return { id: 'agent', title: 'Agent ready', detail: 'Runs in the daemon.', state: 'done' }
}

// before the daemon has answered: every check is listed, none known yet
const CHECKING = [
  ['daemon', 'Daemon'],
  ['login', 'Login'],
  ['agent', 'Agent'],
  ['password', 'Password'],
  ['extension', 'Extension'],
  ['chat', 'Chat model'],
  ['decision', 'Decision model'],
].map(([id, title]) => ({ id, title, detail: 'Checking…', state: 'wait' }))

// the app's looks, as the Settings picker shows them: a tile each with the page's colour, the text's and the accents
const THEMES = [
  ['dark', 'Dark', ['#1d1c1b', '#efede7', ['#e8b84a', '#8c8a84', '#c9a227']]],
  ['light', 'Light', ['#f6f5f1', '#2b2a28', ['#c9a227', '#8c8a84', '#e8b84a']]],
  ['auto', 'Like the system', ['#2a2927', '#efede7', ['#e8b84a', '#f6f5f1', '#8c8a84']]],
]
/** The look, chosen on the spot: never in the way of opening (done always). Palette tiles for the looks, a line to type a colour, and the wallpaper (another one, or browse). */
function lookSteps(paired, look) {
  if (!look) return []
  const custom = look.colour !== 'default' // a colour theme (made here, or chosen in Settings)
  const named = look.colour === 'custom' ? 'Your colour' : look.colour.charAt(0).toUpperCase() + look.colour.slice(1)
  return [
    {
      id: 'theme',
      title: 'Theme',
      detail: custom ? named : THEMES.find(([id]) => id === look.theme)?.[1] || '',
      state: paired ? 'done' : 'wait',
      choices: THEMES.map(([id, label, [bg, fg, dots]]) => ({
        id,
        label,
        bg,
        fg,
        dots,
        on: !custom && id === look.theme,
      })),
      colour: true,
    },
    {
      id: 'wallpaper',
      title: 'Wallpaper',
      detail: look.wall || 'None yet.',
      state: paired ? 'done' : 'wait',
      action: { id: 'wallpaper', label: 'Another one' },
      browse: true,
    },
  ]
}

const UNSUPPORTED = {
  phase: 'unsupported',
  headline: 'Open Zod on your computer.',
  note: 'Zod works through a small program, the daemon, that runs on a Mac, a Windows PC or a Linux computer.',
  canSkipExt: false,
  steps: [],
}

// the page opens when everything is in place: the daemon, logging in, its agent, then the password, the extension and the models, each of which is filled in here or put off with "Later"
const phaseOf = (running, paired, agentOk, restOk) =>
  !running ? 'install' : !paired ? 'login' : !agentOk ? 'agent' : !restOk ? 'setup' : 'ready'
const HEADLINES = {
  install: 'Set up Zod',
  login: 'Log in',
  agent: 'Starting Zod',
  setup: 'Set up Zod',
  ready: 'Connected.',
}
const headlineOf = (phase, o) => (phase === 'install' && o.lost ? 'The daemon is not running.' : HEADLINES[phase])

/**
 * What the splash shows for what the daemon says (the answer of /api/daemon, or null while it is not known) and for this machine.
 * { phase: 'checking' | 'unsupported' | 'install' | 'login' | 'agent' | 'setup' | 'ready', headline, note?, canSkipExt, canRemote, steps: [{ id, title, detail, state, cmd?, alt?, action?, field? }] }
 * state: 'done' | 'now' | 'wait'. field: an input the step shows ('login' | 'password'). o: { env, command, noExt, lost, waited (ms on the extension step) }.
 */
export function gateView(j, o = {}) {
  const env = o.env || detectEnv()
  // nothing can be put off: every check is done here. The one way out is the extension where this browser cannot run it (not Chrome, Edge or Brave) and the daemon is on this computer.
  const mayLeave = !env.chromium && !j?.remote
  o = {
    ...o,
    mayLeave,
    skipped: mayLeave && o.skipped?.extension ? { extension: true } : {},
    noExt: mayLeave && !!o.noExt,
  }
  if (!j) return { phase: 'checking', headline: 'Checking Zod…', canSkipExt: false, canRemote: false, steps: CHECKING }
  if (env.mobile) return UNSUPPORTED
  const command = o.command ?? installCommand(env.os === 'windows' ? 'Win32' : env.os === 'mac' ? 'MacIntel' : 'Linux')
  const running = !!j.running
  const paired = running && !!j.paired
  const ext = paired && !!j.extension?.connected
  const steps = [
    daemonStep(j, env, o, command, machineOf(j), running && Number(j.apiLevel || 0) < MIN_API),
    loginStep(j, running, paired),
    agentStep(j, paired),
    passwordStep(j, paired, o),
    extensionStep(j, env, o, paired, ext),
    ...modelSteps(j, paired, o),
    ...lookSteps(paired, o.look),
  ]
  const agentOk = !j.hub || j.hub === 'running'
  const phase = phaseOf(
    running,
    paired,
    agentOk,
    steps.slice(3).every((x) => x.state === 'done'),
  )
  return {
    phase,
    headline: headlineOf(phase, o),
    canSkipExt: false,
    canRemote: phase === 'install' || phase === 'login',
    steps: phase === 'install' ? steps.slice(0, 1) : steps, // (no daemon: only that check, the rest cannot be known; also when ready: the splash shows them being checked, one by one, before it opens the app)
  }
}
