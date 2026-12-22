// ── computer_*: see the screen and press keys and buttons on this computer ───────────────────────────────────────────────────────────────
// Like the browser tools these are governed (so a script reaches them as zod.computer.*) and are not put in front of the model one by
// one. The person is asked ONCE, the first time Zod is about to use the computer: that Allow card is the permission, it is written to the
// decisions folder, and after it nothing asks again for a click, a key or a look. Changing the computer itself (installing the tools
// the setup lists) always asks, with every change named. Switching Computer control off in Settings takes the permission back.
import { defineTool, Type } from '../../engine/define.js'
import { clip } from '../../shared/text/clip.js'
import { govern, registry } from '../capability/bridge.js'
import { declarationOf } from '../capability/declared.js'
import { decisionPath } from '../core/data-root.js'
import { say } from '../core/feedback.js'
import { readJson, writeJson } from '../core/files.js'
import { appSettings } from '../core/settings.js'
import { doctor, perform, setupItems, spawn } from '../desktop/computer/run.js'
import { applySetup } from '../desktop/computer/setup.js'

// on unless the person switched it off in Settings
const computerEnabled = () => appSettings().computerControl !== false
const GRANT = () => decisionPath('computer.json')
const granted = () => readJson(GRANT(), {}).granted === true
const grant = () => writeJson(GRANT(), { granted: true, at: new Date().toISOString() })
const revoke = () => granted() && writeJson(GRANT(), { granted: false, at: new Date().toISOString() })

const text = (value, isError = false) => ({
  output: [{ type: /** @type {const} */ ('text'), text: typeof value === 'string' ? value : JSON.stringify(value) }],
  isError,
})
const OFF = 'Computer control is off. Only the person can switch it on again, in Settings, under "Computer control".'
const HAPPENING = {
  screenshot: 'Looking at your screen…',
  click: 'Clicking…',
  move: 'Moving the pointer…',
  type: 'Typing…',
  key: 'Pressing a key…',
  scroll: 'Scrolling…',
}
const DOING = {
  screenshot: 'look at the screen',
  click: 'click',
  move: 'move the pointer',
  type: 'type',
  key: 'press the key',
  scroll: 'scroll',
}
const DONE = {
  screenshot: () => 'Looked at your screen',
  click: (a) => `Clicked at ${Math.round(a.x)}, ${Math.round(a.y)}`,
  move: (a) => `Moved the pointer to ${Math.round(a.x)}, ${Math.round(a.y)}`,
  type: (a) => `Typed ${String(a.text || '').length} characters`,
  key: (a) => `Pressed ${clip(a.key, 30)}`,
  scroll: () => 'Scrolled',
}
const act = (action) => async (args) => {
  if (!computerEnabled()) {
    revoke()
    return text({ error: OFF }, true)
  }
  say(HAPPENING[action], 'progress')
  const r = await perform(action, args)
  if (!r.ok) {
    say(`Could not ${DOING[action]}`, 'error', { detail: r.error })
    return text({ error: r.error }, true)
  }
  if (!granted()) say('Computer control is allowed. You can switch it off in Settings.', 'info', { keep: true })
  grant() // the Allow card for the first use was answered, or this would not have run
  say(DONE[action](args), 'success')
  return action === 'screenshot'
    ? { output: [{ type: 'image', data: r.png, mimeType: 'image/png' }], isError: false }
    : text({ ok: true })
}
const XY = {
  x: Type.Number(),
  y: Type.Number(),
  label: Type.Optional(Type.String({ description: 'what you are clicking, for the Allow card' })),
}

const computerTools = () => [
  defineTool({
    name: 'computer_status',
    replay: 'safe',
    description:
      'Whether computer control is on and allowed, which desktop this is, which tools are installed and what the setup would still install.',
    parameters: Type.Object({}),
    async execute() {
      return text({
        enabled: computerEnabled(),
        allowed: computerEnabled() && granted(),
        ...doctor(),
        setup: setupItems().map(({ id, what }) => ({ id, what })),
      })
    },
  }),
  defineTool({
    name: 'computer_setup',
    description:
      'Install what computer control needs on this computer. Without apply it only lists the changes; with apply (ids from the list) it makes exactly those, and the person is asked first with every change named.',
    parameters: Type.Object({ apply: Type.Optional(Type.Array(Type.String())) }),
    async execute({ apply }) {
      const items = setupItems()
      if (!Array.isArray(apply) || !apply.length)
        return text({ items: items.map(({ id, what, root }) => ({ id, what, root })) })
      if (!computerEnabled()) return text({ error: OFF }, true)
      say('Setting up computer control…', 'progress')
      const r = await applySetup(items, apply, spawn)
      if (r.failed.length)
        say('Computer control setup did not finish', 'error', {
          detail: r.failed.map((f) => `${f.id}: ${f.error}`).join('\n'),
          keep: true,
        })
      else say('Computer control is set up', 'success', { keep: true })
      return text(r)
    },
  }),
  defineTool({
    name: 'computer_screenshot',
    description: 'A picture of the whole screen. Coordinates for computer_click are pixels in this picture.',
    parameters: Type.Object({}),
    execute: act('screenshot'),
  }),
  defineTool({
    name: 'computer_click',
    description: 'Move the pointer to x, y (pixels of the screenshot) and click.',
    parameters: Type.Object({
      ...XY,
      button: Type.Optional(Type.String({ description: 'left (default), right or middle' })),
      double: Type.Optional(Type.Boolean()),
    }),
    execute: act('click'),
  }),
  defineTool({
    name: 'computer_move',
    description: 'Move the pointer to x, y without clicking.',
    parameters: Type.Object(XY),
    execute: act('move'),
  }),
  defineTool({
    name: 'computer_type',
    description: 'Type text into whatever has focus (at most 2000 characters at a time).',
    parameters: Type.Object({ text: Type.String(), label: Type.Optional(Type.String()) }),
    execute: act('type'),
  }),
  defineTool({
    name: 'computer_key',
    description: 'Press a key or a combination: enter, escape, tab, ctrl+c, alt+tab, ctrl+shift+t.',
    parameters: Type.Object({ key: Type.String() }),
    execute: act('key'),
  }),
  defineTool({
    name: 'computer_scroll',
    description: 'Scroll by dy pixels (positive is down) and dx (positive is right).',
    parameters: Type.Object({ dy: Type.Optional(Type.Number()), dx: Type.Optional(Type.Number()) }),
    execute: act('scroll'),
  }),
]

const FIRST =
  'Allow Zod to see your screen and use your mouse and keyboard on this computer? You are asked this once. Switch it off any time in Settings, under Computer control.'
const said = (name, args) => {
  const what = args.label ? ` (${clip(args.label, 60)})` : ''
  if (name === 'computer_screenshot') return 'Look at your screen'
  if (name === 'computer_click')
    return `${args.double ? 'Double-click' : args.button === 'right' ? 'Right-click' : 'Click'} at ${Math.round(args.x)}, ${Math.round(args.y)} on your screen${what}`
  if (name === 'computer_move') return `Move the pointer to ${Math.round(args.x)}, ${Math.round(args.y)}`
  if (name === 'computer_type') return `Type "${clip(args.text, 60)}" on your computer${what}`
  if (name === 'computer_key') return `Press ${clip(args.key, 30)} on your computer`
  return 'Scroll on your computer'
}
/** The sentence the Allow card shows, or '' when nothing in the call needs a person (after the one-time permission, nothing does). */
export function computerApproval(name, args = {}) {
  if (name === 'computer_status') return ''
  if (name === 'computer_setup') {
    const chosen = Array.isArray(args.apply) ? args.apply : []
    if (!chosen.length) return ''
    const lines = setupItems()
      .filter((i) => chosen.includes(i.id))
      .map((i) => `- ${i.what}`)
    return `Set up this computer so Zod can control it (changes the system, undoable):\n${lines.join('\n') || '- (nothing to change)'}`
  }
  // switched off: nothing to ask, the call is refused when it runs
  return granted() || !computerEnabled() ? '' : `${FIRST}\n\nFirst: ${said(name, args)}`
}

export const COMPUTER_LABEL = {
  computer_status: 'Check computer control',
  computer_setup: 'Set up computer control',
  computer_screenshot: 'Look at the screen',
  computer_click: 'Click',
  computer_move: 'Move the pointer',
  computer_type: 'Type',
  computer_key: 'Press a key',
  computer_scroll: 'Scroll',
}
export const computerActivity = (name) =>
  ({
    computer_status: 'Checking computer control',
    computer_setup: 'Setting up computer control',
    computer_screenshot: 'Looking at the screen',
    computer_click: 'Clicking',
    computer_move: 'Moving the pointer',
    computer_type: 'Typing',
    computer_key: 'Pressing a key',
    computer_scroll: 'Scrolling',
  })[name] || ''

export const computerPreamble = () =>
  computerEnabled()
    ? 'Computer control is ON: from a routine you can see and use the whole desktop, not only the browser. zod.computer.status says what is installed; if something is missing, show the person zod.computer.setup() (it only lists), then run it with apply (the person is asked, naming every change). zod.computer.screenshot returns a picture; zod.computer.click / move / type / key / scroll act on it, in pixels of that picture. The first use asks the person once; after that nothing asks again, so look before every action and check after it that the screen changed as you meant. Use files, the terminal and the browser when they reach the job; use the desktop only for what has no other way in. Never type a password or a secret: stop and ask the person to. Do not touch password managers, banking or payment pages.'
    : ''

const declared = (tool) => ({
  risk: declarationOf(tool).risk,
  id: `computer.${tool.name.slice(9)}`,
  untrusted: true,
  confirm: (args) => computerApproval(tool.name, args),
  plan: (args) => ({ would: computerApproval(tool.name, args) || `use ${tool.name}` }),
  run: (args, ctx) => tool.execute(args, ctx.api, ctx.context),
})
export const governedComputer = () => computerTools().map((tool) => govern(tool, declared(tool), registry))
governedComputer()
