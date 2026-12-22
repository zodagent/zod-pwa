// ── What the agent is told about itself, and which tools it is shown ────────────────────────────────────────────────────────────────
// Facts about this moment (the prompt is zod/ZOD.md), the tools in front of the model, and how attachments reach it.
import { governTools } from '../capability/declared.js'
import { capabilityPreamble } from '../connectors/capabilities.js'
import { effectiveSettings } from '../core/folder-settings.js'
import { folderOf } from './workspace.js'

export class AgentUnavailable extends Error {}

// ── what the agent is told about itself ──
// Facts about this moment (zod.js has the prompt).
// What the model is told besides PROMPT (zod.js): facts about this moment, never rules about how to behave. What Zod can reach is read from what is
// running this second (capabilityPreamble), so a connector switched off is never promised.
export const PREAMBLE = () => {
  const folder = folderOf()
  return [
    capabilityPreamble(),
    folder ? `Working folder: ${folder}.` : 'No working folder is chosen.',
    effectiveSettings().yolo
      ? 'Auto mode is on: the person has asked for attended work to go ahead without asking.'
      : '',
  ]
    .filter(Boolean)
    .join('\n')
}

// A chat that lives in the browser's side panel (a run id starting panel-) is about the page the person is looking at: a model that is not told so reaches for
// whatever tool is nearest (a plugin's overview, again and again). Said to the model only; the chat shows what the person typed.
export const panelNote = (runId, settings = {}) =>
  /^panel-/.test(String(runId || ''))
    ? '[This chat is in the browser side panel. The person is looking at the page named below. ' +
      (settings.browserControl
        ? 'To do anything on that page or on the web (search, click, type, play, scroll, open a site), write the whole job as one routine and run it with routine_run: zod.browser.snapshot reads the page, zod.browser.click / type / press / navigate act on it, and the script checks each step itself. '
        : "Browser control is off, so tell the person to switch Browser on in this panel's context view if they want you to act on the page. ") +
      'For tabs (close, switch, list, open) start with zod.browser.tabs: the tab the person means may not be the one they are looking at. Read the page only when you need its content. ' +
      'Answer questions about the page from its text. Do not call unrelated tools (schedules, files) unless asked.' +
      (settings.yolo
        ? ' Auto mode is on: carry the whole job through to the end yourself, check it, and do not ask for confirmation.'
        : '') +
      ']\n'
    : ''
const BROWSER_TOOL = /^(browser|computer)_/
// The model starts with a few tools, and the rest of Zod through them: every other tool of the app is also a capability, so a script
// (routine_run) reaches it as zod.<family>.<action>, and capability_find / zod.help() say what exists. Everything not in CORE is
// deferred: it is not in front of the model, a script reaches it. The browser tools follow Browser control.
// `deferred` is read on every request, so a setting takes effect on the next message.
// The four tools the model has: look at files, run a script, keep a script. Everything else (writing files, running commands, the browser, the
// web, connectors, the app) is a capability a script reaches, so a job is planned as ONE program, run, checked and fixed, not done a call at a time.
export const CORE = new Set(['files_list', 'files_read', 'routine_run', 'routine_save'])
// ZOD_EAGER_TOOLS=1 offers every tool: for tests that script a tool call directly. The app never sets it.
const eager = () => process.env.ZOD_EAGER_TOOLS === '1'
// `deferred` is read on every request, so the switch and the settings take effect on the next message, not at registration
const offered = (t, always = false) => {
  const own = t.deferred === true
  return Object.defineProperty({ ...t }, 'deferred', {
    get: () => own || always || (!eager() && !CORE.has(t.name)),
    enumerable: true,
  })
}
export const lazy = (ext, { browser = false } = {}) => ({
  ...ext,
  // the browser tools are governed (so a routine reaches them as zod.browser.*) but not put in front of the model: a job in the browser is
  // written as ONE routine (routine_run), not clicked through one call at a time with a model round trip for each
  tools: governTools(ext.tools || [])
    .filter((t) => eager() || browser || !BROWSER_TOOL.test(t.name)) // `browser`: a decision model picks a tab or an element from what is listed, so these are known to it
    .map((t) => offered(t)),
})

// Attachments always go with the message: pictures as pictures (a model that can see reads them), small text files put in the message
// itself. Anything that cannot be read is left to file_read.
export async function withAttachments(content, files, _cfg) {
  if (!files?.length) return content
  const { getFile, fileBytes, readText } = await import('./files.js')
  const parts = [],
    inline = []
  for (const f of files) {
    const rec = getFile(f.id)
    if (!rec) continue
    try {
      if (/^image\/(png|jpe?g|gif|webp)$/i.test(rec.type) && rec.size <= 8 * 1024 * 1024)
        parts.push({ type: 'image', data: fileBytes(rec).toString('base64'), mimeType: rec.type })
      else {
        const t = readText(rec, { maxChars: 30000 })
        if (t?.text) inline.push(`--- ${rec.name} ---\n${t.text}`)
      }
    } catch {
      /* left to file_read */
    }
  }
  if (!parts.length && !inline.length) return content
  return [
    {
      type: 'text',
      text: content + (inline.length ? `\n\n[Contents of the attached text files]\n${inline.join('\n\n')}` : ''),
    },
    ...parts,
  ]
}
