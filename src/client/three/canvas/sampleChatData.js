import { DATA } from './hitRegions.js'

DATA.chat = {
  c0: [
    {
      t: 'user',
      text: 'Make a 2D canvas playground where my chats and routines are physics cards I can throw around.',
    },
    {
      t: 'assistant',
      text: 'Building the physics world and the pixel effects first, then the overlay on top of the app.',
    },
    { t: 'muted', text: 'Ran 5 commands, edited 3 files' },
    { t: 'muted', text: 'My test had a silly expectation; fixing it, then writing the overlay.' },
    {
      t: 'tool',
      text: 'Ran 7 commands, read 4 files',
      extra: '+1',
      toast: '7 commands run, 4 files read',
      open: 'Terminal',
    },
    {
      t: 'p',
      lines: [
        [
          'The playground is built and committed as ',
          { k: 'code', t: '75e0bb58' },
          ' on ',
          { k: 'code', t: 'new-zod/canvas-stage' },
          '. It’s an overlay, so',
        ],
        ['none of the app’s pages changed. I ran it in real Chrome on a throwaway server (not your live vaults).'],
        ['I haven’t tried other themes or light mode, touch, or the desktop app’s own webview, and the'],
        ['throwaway vault had no routines, so only sample cards appeared.'],
      ],
    },
    {
      t: 'p',
      lines: [
        [
          { k: 'b', t: 'How to open it:' },
          ' press ',
          { k: 'b', t: 'Ctrl+K' },
          ' in the app, or run ',
          { k: 'code', t: 'window.zod.open()' },
          ' in the console, or open the',
        ],
        ['app with ', { k: 'code', t: '#play' }, ' on the address. Esc closes it.'],
      ],
    },
    { t: 'p', lines: [[{ k: 'b', t: 'What it does:' }]] },
    {
      t: 'bullets',
      items: [
        [
          ['Your routines and chats appear as cards in the app’s colours and font. They fall in from the top'],
          ['and stack.'],
        ],
        [['You can drag a card and throw it. It leans into the throw and squashes when it lands.']],
        [['Double-clicking a card blows it into pixels. They scatter, fall, and spring back together.']],
        [
          ['Holding Shift and dragging over a card melts it. When you let go, the pixels return and the card'],
          ['is whole again.'],
        ],
        [['A small counter shows the frame rate. It held 60 fps in my run.']],
      ],
    },
    { t: 'p', lines: [[{ k: 'b', t: 'How it’s built:' }]] },
    {
      t: 'bullets',
      items: [
        [
          [
            { k: 'link', t: 'zodPlayWorld.js' },
            ' is the physics and ',
            { k: 'link', t: 'zodPlayPixels.js' },
            ' is the pixel particles. Both are plain logic with',
          ],
          ['unit tests.'],
        ],
        [[{ k: 'link', t: 'zodPlay.js' }, ' is the canvas, input and drawing, and it uses the shared stage loop.']],
        [['It only reads titles from the app and writes nothing back.']],
      ],
    },
    {
      t: 'p',
      lines: [
        ['The physics uses boxes with a lean and squash effect, not full rotating bodies. If you want cards that'],
        ['tumble and pile at angles, that’s the next step up.'],
      ],
    },
    {
      t: 'p',
      lines: [
        ['The box above asks which part of the app to make playable first. Real chats and routines, or the'],
        ['policy switches (off, ask, allow) as a slider with a face, are my two suggestions.'],
      ],
      gap: 27,
    },
    {
      t: 'card',
      id: 'card',
      recap: [
        'The playground is built and committed (75e0bb58, branch new-zod/canvas-stage). Ctrl+K opens Zod’s',
        'cards as a 2D canvas game; checks and 10 new unit tests pass, and a Chrome run showed throw, shatter',
        'and reform. Only Chrome and sample cards were tried.',
      ],
      question: 'Try it, then what should we make playable first?',
      buttons: [{ label: 'Real chat list', primary: true, kbd: ['Ctrl'] }, { label: 'Policy switches' }],
    },
    {
      t: 'feedback',
      id: 'feedback',
      question: 'How is Claude doing this session?',
      options: ['Bad', 'Fine', 'Good'],
    },
  ],
}

DATA.fallbackChat = [
  { t: 'user', text: 'Pick up where we left off on “{title}”.' },
  {
    t: 'assistant',
    text: 'Sure. This is a sample conversation in the Three.js recreation, so there is nothing more to see here. Type a message below to add to it.',
  },
]

DATA.replies = [
  {
    re: /\b(hi|hello|hey)\b/i,
    text: 'Hello! Ask me about the card playground, press Ctrl+K for the command palette, or try /new and /clear.',
  },
  {
    re: /(physics|card|play|throw|shatter|melt)/i,
    text: 'The playground runs a small rigid-box world: cards fall, lean into throws and squash on landing. Double-click one to blow it into pixels, or hold Shift and drag across it to melt it. Press Ctrl+Alt+P to try it now.',
  },
  {
    re: /(theme|dark|light|colou?r)/i,
    text: 'Theme is a palette remap done in the renderer, so every shape and text colour flips together. Toggle it with Ctrl+Shift+L or in Settings.',
  },
  {
    re: /(panel|resize|sidebar|width)/i,
    text: 'Drag the thin divider at the sidebar’s right edge or the right panel’s left edge to resize them. Double-click a divider to reset it.',
  },
  {
    re: /(help|what can)/i,
    text: 'Try: the terminal tab (type help), the Changes tab (click a file for its diff), Files (open a file), Artifacts and Plugins pages, Settings, and the command palette on Ctrl+K.',
  },
]

DATA.defaultReply =
  'Got it. This page is a Three.js recreation of the UI, so there is no model behind this box. You said: “{text}”'

DATA.env = {
  place: 'This computer',
  project: 'zodagent',
  path: '~/Documents/zod',
  branch: 'new-zod/canvas-stage',
}

DATA.context = {
  used: '23% used',
  limit: '234.7K / 1M',
  bar: [
    [0, 50, '#3b82f6'],
    [50, 12, '#f97316'],
    [62, 8, '#10b981'],
    [70, 6, '#f59e0b'],
    [76, 12, '#8c8a84'],
  ],
  rows: [
    ['Messages', '178.7K', '17.9%', '#3b82f6', 1],
    ['MCP tools', '15.5K', '1.6%', '#f97316', 1],
    ['System tools', '15K', '1.5%', '#10b981', 0],
    ['System prompt', '10.4K', '1.0%', '#f59e0b', 0],
    ['MCP server instructions', '3.2K', '0.3%', '#8c8a84', 1],
  ],
  dim: [
    ['Autocompact buffer', '33K', '3.3%', '#6a6965'],
    ['Free space', '732.3K', '73.2%', '#2b2b29'],
  ],
  deferred: [
    ['MCP tools (deferred)', '338.5K', '—', '#6a6965'],
    ['System tools (deferred)', '25.3K', '—', '#6a6965'],
  ],
  drops: [
    [
      'mcp',
      'MCP tools',
      '384',
      [
        ['supabase', '32'],
        ['figma', '47'],
        ['apollo', '105'],
      ],
    ],
  ],
}

DATA.connectors = [
  ['A', 'Apollo'],
  ['A', 'Atlassian'],
  ['C', 'Calendly'],
]

DATA.moreConnectors = [
  ['C', 'Clay'],
  ['C', 'Close'],
  ['C', 'Crunchbase'],
]

DATA.tabs = [['list', 'Details']]

DATA.models = ['Fable 5.1', 'Opus 5.5', 'Sonnet 5.5']

DATA.efforts = ['Low', 'Medium', 'High']

DATA.modes = ['Ask', 'Auto', 'Plan']

DATA.slash = [
  ['/settings', 'Open your settings'],
  ['/wallpaper', 'Change the wallpaper'],
  ['/shortcuts', 'Keyboard shortcuts'],
  ['/notifications', 'What needs you'],
  ['/routines', 'Your routines'],
  ['/connectors', 'The apps I am connected to'],
  ['/usage', 'How much we have talked'],
  ['/context', 'What this chat carries'],
  ['/update', 'Check for updates'],
  ['/search', 'Search your chats: /search words'],
  ['/folder', 'Choose the folder I work in'],
  ['/model', 'Choose the model'],
  ['/mode', 'Ask first or Auto: /mode auto'],
  ['/theme', 'Dark, light or auto: /theme light'],
  ['/compact', 'Compact this chat'],
  ['/demo', 'Every chat block; /demo jev to play, /demo splash'],
  ['/ui', 'Have Jev build a form or a data view: /ui ask me my name and age'],
  ['/menu', 'Everything in Zod'],
  ['/new', 'Start a new chat'],
  ['/clear', 'Clear this chat'],
  ['/status', 'Where things stand'],
  ['/tour', 'Take the tour'],
]

DATA.attachSamples = [
  ['zodPlay.js', '8 KB'],
  ['zodPlayWorld.js', '5 KB'],
  ['screenshot.png', '412 KB'],
  ['notes.md', '2 KB'],
  ['vault-export.json', '96 KB'],
]

DATA.artifacts = [
  {
    id: 'a1',
    title: 'Zod design system',
    kind: 'Page',
    c: '#e8b84a',
    upd: '2h ago',
    desc: 'Colour tokens, type scale and the core components used across Zod.',
  },
  {
    id: 'a2',
    title: 'Pitch deck',
    kind: 'Deck',
    c: '#6c5ce0',
    upd: 'Yesterday',
    desc: 'Twelve slides: problem, product, traction, roadmap and ask.',
  },
  {
    id: 'a3',
    title: 'Launch dashboard',
    kind: 'Dashboard',
    c: '#10b981',
    upd: '3d ago',
    desc: 'Signups, activation and retention for the first launch week.',
  },
  {
    id: 'a4',
    title: 'Release notes',
    kind: 'Doc',
    c: '#3b82f6',
    upd: '4d ago',
    desc: 'What changed in the latest build, grouped by area.',
  },
  {
    id: 'a5',
    title: 'Card physics demo',
    kind: 'Page',
    c: '#f59e0b',
    upd: '5d ago',
    desc: 'A standalone page with draggable, throwable chat cards.',
  },
  {
    id: 'a6',
    title: 'Routines overview',
    kind: 'Dashboard',
    c: '#e5534b',
    upd: '1w ago',
    desc: 'Every scheduled routine with its last run and next run.',
  },
  {
    id: 'a7',
    title: 'Teams page mockup',
    kind: 'Page',
    c: '#4f86e8',
    upd: '1w ago',
    desc: 'Member list, roles and invite flow for the Teams page.',
  },
  {
    id: 'a8',
    title: 'Onboarding guide',
    kind: 'Doc',
    c: '#8c8a84',
    upd: '2w ago',
    desc: 'A first-day checklist for new people joining the vault.',
  },
]

DATA.plugins = [
  {
    id: 'p1',
    name: 'Deploy',
    by: 'Zod',
    desc: 'Ship branches to staging and production with one command.',
    n: '12.4k',
  },
  {
    id: 'p2',
    name: 'Code review',
    by: 'Zod',
    desc: 'Review a diff for bugs, reuse and simplification.',
    n: '9.8k',
    installed: true,
  },
  { id: 'p3', name: 'Figma', by: 'Figma', desc: 'Read designs and push code back into Figma files.', n: '7.1k' },
  {
    id: 'p4',
    name: 'Supabase',
    by: 'Supabase',
    desc: 'Query tables, run migrations and read logs.',
    n: '6.5k',
    installed: true,
  },
  { id: 'p5', name: 'Remotion', by: 'Remotion', desc: 'Create and render videos from React components.', n: '3.2k' },
  { id: 'p6', name: 'Apollo', by: 'Apollo', desc: 'Prospect, enrich leads and load sequences.', n: '2.9k' },
  { id: 'p7', name: 'Notion', by: 'Notion', desc: 'Search and update pages in your workspace.', n: '5.4k' },
  { id: 'p8', name: 'Scheduler', by: 'Zod', desc: 'Run prompts on a cron schedule in the background.', n: '4.0k' },
]

DATA.files = [
  {
    n: 'zod',
    open: true,
    kids: [
      {
        n: 'src',
        open: true,
        kids: [{ n: 'zodPlay.js' }, { n: 'zodPlayWorld.js' }, { n: 'zodPlayPixels.js' }, { n: 'stage.js' }],
      },
      { n: 'tests', kids: [{ n: 'world.test.js' }, { n: 'pixels.test.js' }] },
      { n: 'README.md' },
      { n: 'package.json' },
    ],
  },
]

DATA.fileText = {
  'zodPlay.js':
    "import { World } from './zodPlayWorld.js';\nimport { Pixels } from './zodPlayPixels.js';\n\n// Reads titles only — never writes back to the app.\nexport function zodPlay(stage) {\n  const world = new World({ gravity: 2400 });\n  stage.cards().forEach((c, i) => world.add(c, i * 90));\n  stage.loop(dt => {\n    world.step(dt);\n    stage.draw(world.bodies, new Pixels(world));\n  });\n}",
  'zodPlayWorld.js':
    'export class World {\n  constructor({ gravity }) { this.g = gravity; this.bodies = []; }\n  add(card, delay) { this.bodies.push({ card, x: 0, y: -80 - delay, vx: 0, vy: 0 }); }\n  step(dt) {\n    for (const b of this.bodies) {\n      b.vy += this.g * dt;\n      b.x += b.vx * dt; b.y += b.vy * dt;\n      b.lean = Math.max(-0.35, Math.min(0.35, b.vx * 0.0012));\n    }\n  }\n}',
  'zodPlayPixels.js':
    'export class Pixels {\n  constructor(world) { this.world = world; this.live = []; }\n  shatter(body) { /* sample the card into 6px blocks */ }\n  melt(body) { /* same, but drip */ }\n  reform() { /* spring every block back home */ }\n}',
  'stage.js':
    'export const stage = { cards: () => [], loop: fn => requestAnimationFrame(function t() { fn(1 / 60); requestAnimationFrame(t); }) };',
  'world.test.js':
    "test('cards fall and land', () => {\n  const w = new World({ gravity: 2400 });\n  w.add({}, 0); for (let i = 0; i < 120; i++) w.step(1 / 60);\n  expect(w.bodies[0].y).toBeGreaterThan(0);\n});",
  'pixels.test.js': "test('shatter then reform restores the card', () => { /* ... */ });",
  'README.md':
    '# zod\n\nA vault of notes and routines.\n\n- `src/` the Zod Play overlay\n- `tests/` unit tests for the physics and pixels',
  'package.json': '{\n  "name": "zod",\n  "version": "0.4.0",\n  "scripts": { "test": "vitest" }\n}',
}

DATA.terminalHelp = [
  'help           show this list',
  'ls             list files',
  'cat <file>     print a file',
  'echo <text>    print text',
  'whoami         who am I',
  'date           current date',
  'git status     working tree',
  'git log        recent commits',
  'play           open Zod Play',
  'theme          toggle theme',
  'clear          clear the screen',
]

DATA.gitLog = [
  '75e0bb58 Add Zod Play overlay (new-zod/canvas-stage)',
  '3c1d9aa Stage loop shared by all overlays',
  'b81f20e Unit tests for world and pixels',
  '19ac4d7 Read titles only, never write back',
]
