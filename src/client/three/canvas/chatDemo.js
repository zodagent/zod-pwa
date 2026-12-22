// /demo: every block the chat can show, one after another in one chat, with the real controls, so the whole look can be seen in one place.

import { conv, dirty, msgsOf, st } from './appState.js'
import { startChat } from './chatActions.js'
import { fence } from './chatPanelTexts.js'
import { note } from './chatSay.js'
import { G } from './shared.js'

const BLOCKS = [
  ['Usage', 'zod-usage'],
  ['Connectors', 'zod-connectors'],
  ['Routines', 'zod-routines'],
  ['Notifications', 'zod-notifications'],
  ['Keyboard shortcuts', 'zod-shortcuts'],
  ['The context of this chat', 'zod-context'],
  ['Updates', 'zod-update'],
  ['Where to', 'zod-home'],
  ['Search', 'zod-search'],
  ['Wallpaper', 'zod-wallpapers'],
  ['The folder', 'zod-folder'],
  ['The model', 'zod-model'],
  ['Themes', 'zod-themes'],
  ['Settings, by group', 'zod-tiles'],
  ['One settings group', 'zod-settings', { section: 'browser' }],
]

const UI_FORM = {
  kind: 'form',
  title: 'Plan your trip',
  fields: [
    { id: 'f1', label: 'Where to?', type: 'text', section: 'The trip' },
    { id: 'f2', label: 'How many people?', type: 'number' },
    { id: 'f3', label: 'Start date', type: 'date' },
    { id: 'f4', label: 'Arrival time', type: 'time' },
    { id: 'f5', label: 'Travel by', type: 'choice', options: ['Train', 'Plane', 'Car'] },
    { id: 'f6', label: 'Add-ons', type: 'multi', options: ['Bag', 'Meal', 'Seat'], section: 'The details' },
    { id: 'f7', label: 'Travel insurance?', type: 'yesno' },
    { id: 'f8', label: 'How many nights?', type: 'slider', min: 1, max: 14, step: 1 },
    { id: 'f9', label: 'How excited are you?', type: 'rating' },
    { id: 'f10', label: 'Anything we should know?', type: 'longtext' },
  ],
  submit: 'Send',
}
const UI_DATA = [
  ['A line over time', { kind: 'data', title: 'Messages, last 30 days', source: 'usage.daily', view: 'line' }],
  ['Columns by hour', { kind: 'data', title: 'Busiest hours', source: 'usage.hours', view: 'columns' }],
  ['A calendar heat map', { kind: 'data', title: 'The last half year', source: 'usage.heat', view: 'heat' }],
  ['A ranking', { kind: 'data', title: 'Tools by app', source: 'connectors.tools', view: 'ranked' }],
  [
    'A stripe with its colour map',
    { kind: 'data', title: 'Messages by weekday', source: 'usage.weekday', view: 'bars' },
  ],
  ['Numbers', { kind: 'data', title: 'Notifications', source: 'notifications.levels', view: 'stats' }],
  ['A table with status marks', { kind: 'data', title: 'Routines', source: 'routines.list', view: 'table' }],
  ['A list', { kind: 'data', title: 'Connected apps', source: 'connectors.list', view: 'list' }],
]

/** The splash again, for 4 seconds, with a random picture (the page's own boot screen, made again from the saved markup). */
function demoSplash() {
  if (!window.__zbootHTML) return note('danger', 'The splash is not available here.')
  const z = document.createElement('div')
  z.id = 'zboot'
  z.innerHTML = window.__zbootHTML
  document.body.appendChild(z)
  window.__zboot?.(z)
  setTimeout(() => {
    z.style.opacity = '0'
    setTimeout(() => z.remove(), 450)
  }, 4000)
}

/** Opens a new chat with `title`, and returns what is needed to put messages in it. */
function openDemo(title, said) {
  startChat()
  const c = conv(st.sel)
  if (c) Object.assign(c, { title, fresh: false })
  const msgs = msgsOf(st.sel),
    now = Date.now()
  let t = now
  msgs.push({ r: 'u', t: said, ts: now, local: true })
  return (md, extra = {}) =>
    msgs.push({ r: 'a', t: md, thinking: false, ts: ++t, model: st.model, local: true, ...extra })
}

const DEMOS = {
  follow: [
    { label: '/demo jev', run: () => chatDemo('/demo jev', 'jev') },
    { label: '/demo splash', run: () => chatDemo('/demo splash', 'splash') },
  ],
}

/** /demo: every block. /demo jev: what Jev composes, to play with. /demo splash: the splash again. */
function chatDemo(said, which = '') {
  which = String(which).trim().toLowerCase()
  if (which === 'splash') {
    demoSplash()
    return
  }
  if (which === 'jev') {
    const a = openDemo('Jev components', said || '/demo jev')
    a(
      '**Play with it.** Say what to ask or show, and the decision model builds it under the line, and you can use it right there: type answers, pick, slide, press Send. Try one of the lines, or write your own.',
      {
        follow: DEMOS.follow.filter((f) => f.label !== '/demo jev'),
      },
    )
    a(fence('zod-jevui'))
    a(
      `**A form with every kind of answer** (\`/ui ask me about my trip\`). Send puts the answers in one message.\n\n${fence('zod-ui', UI_FORM)}`,
    )
    for (const [title, spec] of UI_DATA) a(`**${title}** (\`/ui show …\`)\n\n${fence('zod-ui', spec)}`)
    st.stick = false
    st.chatSc = 0
    dirty()
    return
  }
  const a = openDemo('Chat blocks', said || '/demo')
  a('This chat shows every block, with the real controls. Scroll down; each one has a heading.', {
    follow: [
      { label: 'Show the settings', run: () => G.chatPanel('settings') },
      { label: 'Open the wallpaper', run: () => G.chatPanel('wallpaper') },
      ...DEMOS.follow,
    ],
  })
  a('**A run with steps.** After a long run, the headline comes first and the detail under it.', {
    tools: [
      { name: 'read_file', status: 'done', args: { path: 'src/app.js' }, result: '120 lines' },
      { name: 'read_file', status: 'done', args: { path: 'src/ui.js' }, result: '88 lines' },
      { name: 'run_command', status: 'done', args: { command: 'bun test' }, result: '41 pass' },
      { name: 'write_file', status: 'done', args: { path: 'notes.md' }, result: 'saved' },
    ],
  })
  a('**An approval.** The agent asks before it changes anything.', {
    approval: {
      id: 'demo-approval',
      state: 'pending',
      text: 'The agent wants to: Run on this computer: rm -rf build/',
    },
  })
  for (const [title, lang, j] of BLOCKS) a(`**${title}**\n\n${fence(lang, j)}`)
  st.stick = false
  st.chatSc = 0
  dirty()
  note('success', 'Here is every block.')
  note('info', 'This is an info note.')
  note('danger', 'This is what a failure looks like.')
}

G.chatDemo = chatDemo
