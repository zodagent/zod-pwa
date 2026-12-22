// Settings > Your browser > the Zod daemon: its download, and Start / Pause / Resume / Restart / Quit through the app's own server (/api/daemon).
// The app talks to the daemon with the daemon's own token; the page never sees it.
import { toast } from './chatActions.js'

const say = (j) => {
  if (!j.running) return j.installed ? 'The daemon is installed but not running.' : 'The daemon is not installed.'
  if (!j.paired) return 'The daemon is running here but this browser is not connected to it yet (Connect).'
  const chrome = j.extension?.connected ? `Chrome connected (${j.extension.version})` : 'Chrome not connected'
  return `Daemon ${j.version} on port ${j.port}: tools ${j.paused ? 'paused' : 'on'}, ${chrome}.`
}

async function ask(method, action) {
  try {
    const r = await fetch(`/api/daemon${action ? `/${action}` : ''}`, { method })
    const j = await r.json()
    if (j.ok === false) return toast(j.error || 'The daemon did not answer.')
    if (action === 'unlink') return toast('Disconnected from the daemon.')
    if (action === 'quit') return toast('The daemon is stopping. Start it again here or with: zod-daemon start')
    if (action === 'restart') return toast('The daemon is restarting.')
    if (action === 'start') return toast(j.running ? 'The daemon is running.' : 'The daemon did not start.')
    if (action === 'pause') return toast('Daemon tools are paused.')
    if (action === 'resume') return toast('Daemon tools are on.')
    toast(say(j))
  } catch {
    toast('Could not reach the app to ask the daemon.')
  }
}

async function connect() {
  const code = window.prompt(
    'Run  zod-daemon pair  in a terminal and type the code here (or run  zod-daemon open  and skip this):',
  )
  if (!code) return
  try {
    const j = await (
      await fetch('/api/daemon/pair', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      })
    ).json()
    toast(j.ok ? 'Connected to the daemon.' : j.error || 'That did not work.')
  } catch {
    toast('Could not reach the app to pair.')
  }
}

const row = (l, d, label, method, action) => ({ t: 'button', l, d, label, fn: () => void ask(method, action) })

export const daemonRows = () => [
  {
    t: 'button',
    l: 'Download the daemon',
    d: 'A small open-source program that gives Zod and any MCP client your browser tools, with a command line. One command installs it.',
    label: 'Open download',
    fn: () => window.open('https://github.com/zodagent/zod-daemon#install', '_blank', 'noopener'),
  },
  {
    t: 'button',
    l: 'Connect to the daemon',
    d: 'Lets the chat use your Chrome, your files and a terminal, and runs routines when this page is closed. Run zod-daemon open to do it in one click.',
    label: 'Connect',
    fn: () => void connect(),
  },
  row('Disconnect from the daemon', 'This browser forgets its access to the daemon.', 'Disconnect', 'POST', 'unlink'),
  row('Daemon status', 'Is it running, and is Chrome connected to it?', 'Check', 'GET'),
  row('Start the daemon', 'Starts it in the background if it is installed.', 'Start', 'POST', 'start'),
  row('Pause daemon tools', 'Switches its tools off. The daemon keeps running.', 'Pause', 'POST', 'pause'),
  row('Resume daemon tools', 'Switches its tools on again.', 'Resume', 'POST', 'resume'),
  row('Restart the daemon', 'Stops it and starts a fresh copy.', 'Restart', 'POST', 'restart'),
  row('Quit the daemon', 'Ends it. Start it again here or with zod-daemon start.', 'Quit', 'POST', 'quit'),
]
