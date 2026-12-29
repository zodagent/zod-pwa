// The two buttons of Settings > Decision notes. The notes are a numbers-only file on this device (traces/rows.json, kept by the hub, see browser-hub/traces.js):
// Export hands the person that file as a download, Erase deletes it. Nothing here sends it anywhere.
import { toast } from './chatActions.js'

const FILE = '/api/files/traces/rows.json'

export async function exportTraces() {
  const r = await fetch(FILE).catch(() => null)
  const text = r?.ok ? await r.text() : ''
  let count = 0
  try {
    count = JSON.parse(text).length
  } catch {}
  if (!count) return toast('No notes kept yet.')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  a.download = `zod-decision-notes-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(a.href)
  toast(`Saved ${count} notes (numbers only).`)
}

export async function eraseTraces() {
  await fetch(FILE, { method: 'DELETE' }).catch(() => null)
  toast('Notes erased.')
}

// The blind controller (Settings > Decision notes): a small model, downloaded from its own repository (github.com/zodagent/zod-blind-controller) when the person asks, checked and kept on this
// device. It runs beside the agent in shadow and records what it would have ordered; it never acts. The hub does the work (browser-hub/model-pack.js); these are its buttons.
const MODEL = '/api/blind-model'
const ask = (method, sub = '') =>
  fetch(MODEL + sub, { method })
    .then((r) => r.json())
    .catch(() => null)

export async function installBlindModel() {
  toast('Downloading the model...')
  const r = await ask('POST', '/install')
  if (r?.ok)
    return toast(
      `${r.installed.name} ${r.installed.version} installed${r.changed ? '' : ' (already up to date)'}. Shadow only.`,
    )
  toast(`Not installed: ${r?.problem || 'no answer from the app'}`)
}

export async function removeBlindModel() {
  await ask('DELETE')
  toast('The model was removed from this device.')
}

/** The rows of the section: the switch and the two buttons. `tg` is the schema's toggle row maker. */
export const blindRows = (tg) => [
  tg(
    'Also let the model replay',
    'Needs the model-in-charge switch: repeat what worked for a request seen before, with no model request. Off.',
    'modelCanReplay',
  ),
  tg(
    'Also let the model render',
    "Needs the model-in-charge switch: put a reply together from the app's own results. Off.",
    'modelCanRender',
  ),
  tg(
    'Also let the model steer',
    'Needs the model-in-charge switch: retry, wait, switch, escalate. Off.',
    'modelRunsSteps',
  ),
  tg(
    'Run the blind controller beside the agent',
    'Off. A small model (931 weights, trained in a simulator with no teacher) watches each decision and records what it would have ordered, as numbers, in the decision notes. It never acts. Switching it on downloads it from github.com/zodagent/zod-blind-controller.',
    'blindShadow',
  ),
  {
    t: 'button',
    l: 'Download or update the blind model',
    d: 'Fetches, checks and keeps it on this device. Shadow only.',
    label: 'Download',
    fn: installBlindModel,
  },
  { t: 'button', l: 'Remove the blind model', d: 'Delete it from this device.', label: 'Remove', fn: removeBlindModel },
]
