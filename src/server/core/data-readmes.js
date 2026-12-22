// ── A README in every folder of the data tree: what it holds, who reads and writes it, the contract ─────────────────────────────────────
// Zod keeps everything as plain files, so a person (or the model, with files_list and files_read) can learn the tree by reading it. The
// files are written once, when missing, and never overwritten: they are the owner's to edit. [[links]] use the paths below, so the tree
// is a small web of its own (the docs test follows them).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { settingsMarkdown } from '../../shared/settings-catalog.js'
import { PROMPT } from '../../zod/zod.js'
import { dataFolder } from './data-root.js'
import { writeAtomic } from './files.js'

const see = (...paths) => `\nSee also: ${paths.map((p) => `[[${p}]]`).join(', ')}\n`

/** folder (relative to the data folder) -> the README text. */
export const DATA_READMES = {
  workspace: `# workspace

What a person can read and edit: the things Zod makes and keeps. It is backed up as one folder. The files API (/api/files) and the model's files_* tools read and write it.
- routines/ what runs by itself (each run is a chat of its own), settings.json the settings, notifications/ the bell, shortcuts.json the keyboard shortcuts added to the window.

**shortcuts.json** is \`{ "shortcuts": [{ "id": "brief", "keys": "Ctrl Shift M", "label": "Morning briefing", "action": ... }] }\`. keys need Ctrl or Alt and must not be one Zod or the browser uses. action is \`{ "type": "prompt", "text": "...", "send": true }\` (starts a chat with that text), \`{ "type": "routine", "id": "late-orders" }\` (runs that routine) or \`{ "type": "open", "page": "Routines" }\` (Home, Search, Settings, Routines, Connectors, Wallpaper, Shortcuts). Add or change one with zod.app.shortcuts_save; the window shows it at once.
${see('workspace/routines/README', 'state/README')}`,
  'workspace/routines': `# routines

One routine is <id>.js (ONE function) or an ordinary program <id>.py, <id>.sh, <id>.ts, with the first line \`// <when> — <what it does>\` (\`#\` in Python and shell) (for example \`// weekdays 09:00 — list late orders\`). \`by hand\` in place of a time means it runs only when asked (Zod runs it with routine_run, and files_list routines shows it beside the ones that ship with Zod; a file here replaces a shipped one of the same name). <id>.off (empty) switches it off. It runs only the exact file you approved (the approval is kept outside the data folder, so a restore never approves one), and with nobody watching only what is set to allow.
A routine can also be a folder, <name>/CONTEXT.md with \`name:\`, \`when:\`, \`runs:\` (when it runs by itself) and \`off:\` lines between \`---\`, then plain words that are added to what Zod is told while it is on (it can only turn tools off, never on). It may hold run.js (the routine itself), hooks.js (reacts to events listed under \`hooks:\`, \`commands:\` and \`tools:\`, read-only) and tests.json. Code never runs until you allow these exact files (change one byte and it asks again), and never in safe mode. Any number can be on at once; an extension is a folder with a run.js.
Each run of a routine is a chat session of its own (the request, then the result or the error); the clock's note of the last runs is state/routines/<id>.json. A run cut off by a restart leaves nothing and is run again at the next tick.`,
  state: `# state

The app's own bookkeeping: the permission table, the record of what was done, the queue, connectors' settings. Read only through the files API; the app changes it, you change permissions in Settings.
${see('workspace/README')}`,
}

// The two files at the root of an environment that let any agent understand it: ZOD.md is a mirror of the prompt Zod itself uses (rewritten when
// it differs, so it never drifts from the app), AGENTS.md says to read it and holds the person's own notes for this environment (written once).
const MIRROR = (name) =>
  `<!-- Mirrored from Zod's own ${name} each time Zod starts: do not edit here. Put your notes in AGENTS.md. -->\n\n`
const AGENTS = `# This folder is a Zod environment\n\nRead ZOD.md first: it says what is here, how the files and programs work, and how to reason. Your own notes for this environment go below.\n\n`

/** Write each README that is missing. Returns the paths it wrote. */
export function seedDataReadmes(base = dataFolder()) {
  const wrote = []
  for (const [dir, text] of Object.entries(DATA_READMES)) {
    const path = join(base, dir, 'README.md')
    if (existsSync(path)) continue
    writeAtomic(path, text)
    wrote.push(`${dir}/README.md`)
  }
  const zodMd = join(base, 'ZOD.md')
  const want = `${MIRROR('ZOD.md')}${PROMPT}\n`
  if (!existsSync(zodMd) || readFileSync(zodMd, 'utf8') !== want) {
    writeAtomic(zodMd, want)
    wrote.push('ZOD.md')
  }
  const settingsMd = join(base, 'SETTINGS.md')
  const wantSettings = `${MIRROR('SETTINGS.md')}${settingsMarkdown()}`
  if (!existsSync(settingsMd) || readFileSync(settingsMd, 'utf8') !== wantSettings) {
    writeAtomic(settingsMd, wantSettings)
    wrote.push('SETTINGS.md')
  }
  if (!existsSync(join(base, 'AGENTS.md'))) {
    writeAtomic(join(base, 'AGENTS.md'), AGENTS)
    wrote.push('AGENTS.md')
  }
  if (!existsSync(join(base, 'CLAUDE.md'))) {
    writeAtomic(join(base, 'CLAUDE.md'), '@AGENTS.md\n') // Claude Code reads CLAUDE.md and follows the import
    wrote.push('CLAUDE.md')
  }
  return wrote
}
