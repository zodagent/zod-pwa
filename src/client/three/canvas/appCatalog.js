import { st } from './appState.js'
import { ZD } from './demoData.js'
import { store } from './renderCore.js'
import { G, V } from './shared.js'

ZD.builtin = [
  {
    id: 'builtin-briefing',
    title: 'Morning briefing',
    goal: 'Say in a few lines what needs the person this morning: what failed, what waits for approval, what is unread.',
    mode: 'weekdays',
    time: '08:30',
    weekday: null,
    script:
      "const n = await zod.app.notifications_list({ unread: true, limit: 30 })\nconst bad = n.filter((x) => x.tone === 'error' || x.tone === 'warning')\nconst lines = bad.slice(0, 5).map((x) => '- ' + x.title)\nreturn n.length ? n.length + ' unread, ' + bad.length + ' of them problems.' + (lines.length ? '\\n' + lines.join('\\n') : '') : 'Nothing is waiting for you.'",
  },
  {
    id: 'builtin-health',
    title: 'Zod health check',
    goal: 'Look for what is wrong with Zod itself (the model, plugins that did not load, connectors that are down) and say so once.',
    mode: 'daily',
    time: '07:00',
    weekday: null,
    script:
      "const h = await zod.app.health({})\nconst b = await zod.app.browser_status({})\nconst problems = (h.advice || []).slice()\nif (b && b.enabled && !b.connected) problems.push('Browser control is on but the extension is not connected.')\nif (!problems.length) return 'Zod is well.'\nawait zod.app.notify({ title: 'Zod needs a look', body: problems.join(' '), tone: 'warning' })\nreturn problems.join(' ')",
  },
  {
    id: 'builtin-connectors',
    title: 'Connector watch',
    goal: 'Say which connected tools are down, so a job that needs one is not a surprise.',
    mode: 'daily',
    time: '07:05',
    weekday: null,
    script:
      "const c = await zod.app.connectors_list({})\nconst down = c.filter((x) => x.status && x.status !== 'connected')\nreturn down.length ? 'Not connected: ' + down.map((x) => x.name + (x.error ? ' (' + x.error + ')' : '')).join(', ') : c.length + ' connectors, all connected.'",
  },
  {
    id: 'builtin-routine-doctor',
    title: 'Routine doctor',
    goal: 'Find routines that keep failing or never ran, so the agent can fix their script or leave a lesson.',
    mode: 'weekly',
    time: '09:00',
    weekday: 1,
    script:
      "const n = await zod.app.notifications_list({ limit: 100 })\nconst failed = n.filter((x) => x.tone === 'error' && /routine|failed|could not/i.test(x.title))\nif (!failed.length) return 'No routine problems in the bell.'\nreturn failed.length + ' problems: ' + failed.slice(0, 5).map((x) => x.title).join('; ')",
  },
  {
    id: 'builtin-weekly-review',
    title: 'Weekly review',
    goal: 'Count what Zod kept this week (chats and routines) so the person can see it working.',
    mode: 'weekly',
    time: '17:00',
    weekday: 5,
    script:
      "const chats = await zod.app.chats_list({})\nconst week = Date.now() - 7 * 86400000\nconst recent = chats.filter((c) => c.at > week)\nconst n = await zod.app.notifications_list({ limit: 200 })\nreturn recent.length + ' chats this week of ' + chats.length + ' kept; ' + n.filter((x) => x.at > week).length + ' notifications.'",
  },
  {
    id: 'builtin-upkeep',
    title: 'Keep Zod in order',
    goal: 'Look at how Zod is doing (the disk, old notifications and records) and tell the person once if something wants tidying. It only looks; tidying asks first.',
    mode: 'daily',
    time: '07:10',
    weekday: null,
    script:
      "const h = await zod.app.health({})\nconst advice = h.advice || []\nif (!advice.length) return 'Zod is in order.'\nawait zod.app.notify({ title: 'Zod could be tidier', body: advice.join(' '), tone: 'info' })\nreturn advice.join(' ')",
  },
  {
    id: 'builtin-tidy',
    title: 'Weekly tidy preview',
    goal: 'Say what a tidy would remove (read notifications, old records and settings backups older than 30 days) so the person can say yes. It never removes anything itself.',
    mode: 'weekly',
    time: '10:00',
    weekday: 6,
    script:
      "const p = await zod.app.tidy({ what: 'all', olderThanDays: 30 })\nconst n = (p.notifications || 0) + (p.experienceFiles || 0) + (p.settingsBackups || 0)\nif (!n) return 'Nothing to tidy.'\nawait zod.app.notify({ title: 'A tidy is ready', body: p.notifications + ' read notifications, ' + p.experienceFiles + ' old records and ' + p.settingsBackups + ' old backups could go. Ask Zod to tidy up.', tone: 'info' })\nreturn p",
  },
  {
    id: 'builtin-connect',
    title: 'Connect an MCP server',
    goal: 'Connect a tool server to Zod. Input: { name, command, args? } for a program, or { name, url } for an address. It starts untrusted, and each change asks first.',
    mode: 'manual',
    time: null,
    weekday: null,
    script:
      "const i = input || {}\nif (!i.name || !(i.command || i.url)) return 'Say what to connect: input { name, command, args } or { name, url }.'\nconst r = await zod.connector.add_server(i)\nreturn r.error ? 'Could not connect: ' + r.error : 'Connected ' + i.name + ' (' + r.status + ', ' + r.tools + ' tools).'",
  },
  {
    id: 'builtin-learn',
    title: 'Learn from a link',
    goal: 'Read a page about an agent, skill, prompt or workflow so Zod can make it a routine. Input: { url }.',
    mode: 'manual',
    time: null,
    weekday: null,
    script:
      "const url = (input && input.url) || ''\nif (!/^https?:\\/\\//.test(url)) return 'Say which page to learn from: input { url }.'\nconst page = await zod.web.fetch({ url })\nconst text = typeof page === 'string' ? page : page.text || page.content || JSON.stringify(page)\nreturn 'Read ' + url + ' (' + text.length + ' characters). Now make it a routine that does the same:\\n' + text.slice(0, 6000)",
  },
  {
    id: 'builtin-search',
    title: 'Search everything',
    goal: 'Search the app (chats, routines, notifications) and the web for the same words. Input: { q }.',
    mode: 'manual',
    time: null,
    weekday: null,
    script:
      "const q = (input && input.q) || ''\nif (!q) return 'Say what to look for: input { q }.'\nconst r = await zod.app.search({ q, limit: 5 })\nreturn { chats: r.chats, notifications: r.notifications, connectors: r.connectors }",
  },
  {
    id: 'builtin-today',
    title: 'What is on today',
    goal: 'Say what is waiting (unread notifications) and what was talked about today, so the day starts from one line.',
    mode: 'manual',
    time: null,
    weekday: null,
    script:
      "const n = await zod.app.notifications_list({ unread: true, limit: 20 })\nconst chats = await zod.app.chats_list({})\nconst today = chats.filter((c) => c.at > Date.now() - 86400000)\nreturn n.length + ' unread notifications, ' + today.length + ' chats today.'",
  },
]

ZD.ready = [
  {
    id: 'briefing',
    title: 'Morning briefing',
    desc: 'What is scheduled, what changed overnight, and what to look at first.',
    prompt:
      'Give me a short morning briefing: what is scheduled today, any notifications or errors since yesterday, and what I asked you to remember recently.',
    mode: 'weekdays',
    time: '08:30',
    weekday: null,
  },
  {
    id: 'review',
    title: 'Weekly review',
    desc: 'What got done, what slipped, and the three things for next week.',
    prompt: "Write my weekly review from this week's chats: done, slipped, and next week's top three.",
    mode: 'weekly',
    time: '17:30',
    weekday: 5,
  },
]

ZD.readyCats = [
  { id: 'research', name: 'Research the web', desc: 'Search, read pages, compare, and keep what you found' },
  { id: 'code', name: 'Code and projects', desc: 'Check a project, run its tests, explain a failure' },
  { id: 'watch', name: 'Keep Zod healthy', desc: 'Schedules, plugins and connectors: what runs, what is off' },
  { id: 'know', name: 'Docs', desc: 'Find and read what you know' },
  {
    id: 'agents',
    name: 'Routines',
    desc: 'List your routines, or make one',
  },
  { id: 'tools', name: 'Connectors and tools', desc: "Call a connected MCP server's tools" },
  {
    id: 'paths',
    name: 'Decide and repeat',
    desc: 'Forks and loops back: act only when there is something to act on',
  },
]

ZD.langs = [
  { code: 'en', name: 'English', native: 'English', dict: true },
  { code: 'es', name: 'Spanish', native: 'Español', dict: true },
  { code: 'fr', name: 'French', native: 'Français', dict: true },
  { code: 'de', name: 'German', native: 'Deutsch', dict: true },
  { code: 'pt', name: 'Portuguese', native: 'Português' },
  { code: 'it', name: 'Italian', native: 'Italiano' },
  { code: 'nl', name: 'Dutch', native: 'Nederlands' },
  { code: 'tr', name: 'Turkish', native: 'Türkçe' },
  { code: 'ru', name: 'Russian', native: 'Русский' },
  { code: 'pl', name: 'Polish', native: 'Polski' },
  { code: 'ar', name: 'Arabic', native: 'العربية', rtl: true, dict: true },
  { code: 'ur', name: 'Urdu', native: 'اردو', rtl: true, dict: true },
  { code: 'fa', name: 'Persian', native: 'فارسی', rtl: true },
  { code: 'he', name: 'Hebrew', native: 'עברית', rtl: true },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी', dict: true },
  { code: 'bn', name: 'Bengali', native: 'বাংলা' },
  { code: 'zh', name: 'Chinese (Simplified)', native: '简体中文' },
  { code: 'ja', name: 'Japanese', native: '日本語' },
  { code: 'ko', name: 'Korean', native: '한국어' },
  { code: 'id', name: 'Indonesian', native: 'Bahasa Indonesia' },
  { code: 'vi', name: 'Vietnamese', native: 'Tiếng Việt' },
  { code: 'th', name: 'Thai', native: 'ไทย' },
]

export const APPS = {}

export const MODALS = {}

const ZKEYS = [
  'inst',
  'cnPol',
  'custom',
  'routines',
  'runs',
  'people',
  'groups',
  'gw',
  'proposals',
  'notes',
  'pol',
  'vaults',
  'vault',
  'todos',
  'folder',
  'threads',
  'lessons',
  'seen',
  'ext',
  'extPol',
]

if (!st.seen) st.seen = {}

{
  const z = store.get('zd', {})
  ZKEYS.forEach((k) => {
    if (z[k] !== undefined) st[k] = z[k]
  })
}

const _persist0 = V.persist

V.persist = () => {
  _persist0()
  clearTimeout(V.persist._t)
  V.persist._t = setTimeout(() => {
    const o = {}
    ZKEYS.forEach((k) => {
      o[k] = st[k]
    })
    store.set('zd', o)
  }, 350)
}

const dayMs = 86400000
const nowTs = Date.now()

if (!st.inst) st.inst = { filesystem: true, fetch: true, git: true }

if (!st.cnPol) st.cnPol = {}

if (!st.custom) st.custom = []

if (!st.routines)
  st.routines = ZD.builtin.map((b, i) => ({
    id: b.id,
    title: b.title,
    goal: b.goal,
    mode: b.mode,
    time: b.time || '',
    weekday: b.weekday,
    script: b.script,
    on: i < 5,
    builtin: true,
    grants: [],
  }))

if (!st.runs) {
  st.runs = []
  const sched = st.routines.filter((r) => r.on)
  let n = 0
  for (let d = 12; d >= 0; d--)
    sched.forEach((r, _i) => {
      const dt = new Date(nowTs - d * dayMs),
        wd = dt.getDay()
      if (r.mode === 'weekly' && wd !== (r.weekday == null ? 1 : r.weekday)) return
      if (r.mode === 'weekdays' && (wd === 0 || wd === 6)) return
      if (r.mode === 'manual') return
      dt.setHours(+(r.time || '9:00').split(':')[0], +(r.time || '9:00').split(':')[1] || 0, 0, 0)
      if (dt.getTime() > nowTs) return
      const bad = n++ % 11 === 7
      st.runs.push({
        id: `run${n}`,
        rid: r.id,
        title: r.title,
        t: dt.getTime(),
        status: bad ? 'failed' : 'ok',
        ms: 400 + ((n * 137) % 2200),
        result: bad
          ? 'Connector “Slack” is not connected.'
          : {
              'builtin-briefing': 'Nothing needs you this morning.',
              'builtin-health': 'Zod is healthy.',
              'builtin-connectors': 'Every connector is connected.',
              'builtin-routine-doctor': 'Every routine is running well.',
              'builtin-weekly-review': '41 chats, 6 routines (5 run with no model).',
            }[r.id] || 'Done.',
        calls: ['records_find', 'routine_list'].slice(0, 1 + (n % 3)),
      })
    })
  st.runs.sort((a, b) => b.t - a.t)
}

if (!st.pol) st.pol = {}

if (!st.todos)
  st.todos = {
    c0: [
      { t: 'Read the project and check git status', d: true },
      { t: 'Run the checks you pick', d: true },
      { t: 'Build the project', d: false },
      { t: 'Choose where to deploy', d: false },
      { t: 'Clean up old build folders', d: false },
    ],
  }

Object.assign(st, {
  cnTab: 'Installed',
  cnCat: 'All',
  cnQ: '',
  cust: { link: '', addr: '', token: '', cmd: '' },
  rtTab: 'Calendar',
  rtSel: null,
  rtDay: null,
  rtMonth: new Date().getMonth(),
  rtYear: new Date().getFullYear(),
  runFilter: 'All',
  readyCat: 'all',
  open: {},
  bgRuns: 0,
})

/* ---------- little kit ---------- */
export const hashCol = (s) =>
  ['#e8b84a', '#4f86e8', '#3fa66b', '#d99a1f', '#7b6be0', '#e5534b', '#14a89a', '#d0498a'][
    [...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % 8
  ]

Object.assign(G, { hashCol })
