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
  detail:
    paired || !running
      ? ''
      : j.password
        ? 'Your daemon password.'
        : 'The pairing code (zod-daemon open prints a link that logs in for you).',
  state: paired ? 'done' : running ? 'now' : 'wait',
  ...(!paired && running ? { field: 'login' } : {}),
})

const passwordStep = (j, paired) => {
  const set = j.password !== false // an older daemon does not say: it is not asked for one
  if (paired && !set)
    return {
      id: 'password',
      title: 'Set a password',
      detail: 'At least 12 characters. It keeps your chats yours from other computers.',
      state: 'now',
      optional: true,
      field: 'password',
    }
  return {
    id: 'password',
    title: set && paired && j.password === true ? 'Password set' : 'Set a password',
    detail: '',
    optional: true,
    state: set && j.password === true ? 'done' : paired ? 'done' : 'wait',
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
  const ok = ext || !!o.noExt
  const can = !ok && paired && (env.chromium || !!j.remote)
  return {
    id: 'extension',
    title: ext ? 'Extension connected' : 'Add the extension',
    detail: extensionDetail(j, env, o, paired, ext),
    state: ok ? 'done' : paired ? 'now' : 'wait',
    optional: true,
    ...(can ? { action: { id: 'extension', label: 'Set up the extension' } } : {}),
  }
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
  return { id: 'agent', title: 'Agent ready', detail: '', state: 'done' }
}

const UNSUPPORTED = {
  phase: 'unsupported',
  headline: 'Open Zod on your computer.',
  note: 'Zod works through a small program, the daemon, that runs on a Mac, a Windows PC or a Linux computer.',
  canSkipExt: false,
  steps: [],
}

// only these hold the page: the daemon, logging in, and its agent. The password and the extension are shown, never required.
const phaseOf = (running, paired, agentOk) => (!running ? 'install' : !paired ? 'login' : !agentOk ? 'agent' : 'ready')
const HEADLINES = {
  install: 'Set up Zod',
  login: 'Log in',
  agent: 'Starting Zod',
  ready: 'Connected.',
}
const headlineOf = (phase, o) => (phase === 'install' && o.lost ? 'The daemon is not running.' : HEADLINES[phase])

/**
 * What the splash shows for what the daemon says (the answer of /api/daemon, or null while it is not known) and for this machine.
 * { phase: 'checking' | 'unsupported' | 'install' | 'login' | 'agent' | 'ready', headline, note?, canSkipExt, canRemote, steps: [{ id, title, detail, state, cmd?, alt?, action?, field? }] }
 * state: 'done' | 'now' | 'wait'. field: an input the step shows ('login' | 'password'). o: { env, command, noExt, lost, waited (ms on the extension step) }.
 */
export function gateView(j, o = {}) {
  const env = o.env || detectEnv()
  if (!j)
    return { phase: 'checking', headline: 'Looking for the daemon…', canSkipExt: false, canRemote: false, steps: [] }
  if (env.mobile) return UNSUPPORTED
  const command = o.command ?? installCommand(env.os === 'windows' ? 'Win32' : env.os === 'mac' ? 'MacIntel' : 'Linux')
  const running = !!j.running
  const paired = running && !!j.paired
  const ext = paired && !!j.extension?.connected
  const steps = [
    daemonStep(j, env, o, command, machineOf(j), running && Number(j.apiLevel || 0) < MIN_API),
    loginStep(j, running, paired),
    agentStep(j, paired),
    passwordStep(j, paired),
    extensionStep(j, env, o, paired, ext),
  ]
  const phase = phaseOf(running, paired, !j.hub || j.hub === 'running')
  return {
    phase,
    headline: headlineOf(phase, o),
    canSkipExt: false,
    canRemote: phase === 'install' || phase === 'login',
    steps: phase === 'ready' ? [] : steps,
  }
}
