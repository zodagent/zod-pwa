// What Zod says when a panel opens in the chat: the narration, the card that goes in it, and the answers suggested under it.

import { setSchema } from './settingsSchema.js'

/** Zod talks the person through each panel: what it is doing, what each part means, what it suggests, and what to say next. */
const PAST = {
  Counting: 'Counted',
  Checking: 'Checked',
  Looking: 'Looked',
  Loading: 'Loaded',
  Listing: 'Listed',
  Reading: 'Read',
  Asking: 'Asked',
}

let nonce = 0

export const fence = (lang, j = {}) => `\`\`\`${lang}\n${JSON.stringify({ ...j, n: ++nonce })}\n\`\`\``

/** What Zod did to answer, as finished steps ("Reading X" is shown as "Read X"). */
const did = (t) => fence('zod-steps', { steps: [t.replace(/^[A-Z][a-z]+/, (w) => PAST[w] || w)] })
export const PANELS = {
  context: {
    ask: 'Show me the context',
    follow: ['Compact this chat', 'What takes the most space?'],
    md: () =>
      `${did('Counting what this chat sends to the model')}\n\nEvery answer I give carries your messages, what my tools returned, the connectors I can use and my own instructions. This is how full that is, with the controls for it.\n\n${fence('zod-context')}`,
  },
  notifications: {
    ask: 'What needs me?',
    follow: /** @type {(string | { label: string, key: string, run: () => unknown })[]} */ ([
      'Mark everything as read', // chatPanels.js swaps in the real action: the model has no notification tool
      'Why did that routine fail?',
    ]),
    md: () =>
      `${did('Checking what finished, what failed and what is waiting for you')}\n\nHere is what happened while you were busy. Where I ask **Allow** or **Deny**, I will not move until you answer.\n\n${fence('zod-notifications')}`,
  },
  routines: {
    ask: 'Show my routines',
    follow: ['Make a routine that checks my email every Friday', 'Which routines failed?'],
    md: () =>
      `${did('Looking at your routines')}\n\nThese are the things I do on my own. Run one now, turn it on or off, or delete it; I say what I did each time.\n\n${fence('zod-routines')}`,
  },
  connectors: {
    ask: 'Show my connectors',
    follow: ['Install a connector for Notion', 'Which connector has the most tools?'],
    md: () =>
      `${did('Checking which apps I am connected to')}\n\nConnectors let me use other apps. Ask me to add, fix or remove one and I will, and say how it went.\n\n${fence('zod-connectors')}`,
  },
  folder: {
    ask: 'Choose a folder',
    follow: [],
    md: () =>
      `${did('Looking at the folders on this computer')}\n\nPick the folder I should work in: one you used before, or browse this computer a folder at a time. I only touch files inside it.\n\n${fence('zod-folder')}`,
  },
  model: {
    ask: 'Choose a model',
    follow: [],
    md: () =>
      `${did('Asking your provider which models it offers')}\n\nPick the model that thinks for me. Free ones come first; search to find one by name.\n\n${fence('zod-model')}`,
  },
  home: {
    ask: 'What can I do here?',
    follow: [],
    md: () =>
      `Everything in Zod is here in the chat. Press a tile, or type its name (for example *routines* or *settings*). Anything else you say, I will do.\n\n${fence('zod-home')}`,
  },
  wallpaper: {
    ask: 'Change my wallpaper',
    follow: ['Find me a dark forest at night', 'Hide the wallpaper'],
    md: () =>
      `${did('Loading your pictures and asking the wallpaper service for more')}\n\nPick any picture and it becomes your wallpaper straight away, and I will tint the app to match if you like. Your own pictures come first; **Add your own** takes one from your computer, and **Show more** loads more from the service.\n\n${fence('zod-wallpapers')}\n\nOr just describe what you want, for example *a calm blue ocean*, and I will find one for you.`,
  },
  shortcuts: {
    ask: 'Show my keyboard shortcuts',
    follow: ['Add a shortcut', 'Which shortcut opens search?'],
    md: () =>
      `${did("Reading your shortcuts and Zod's built-in ones")}\n\nHere are the keys. To make a new one, tell me the keys and what they should do, for example *when I press Ctrl Shift M, start a new chat*.\n\n${fence('zod-shortcuts')}`,
  },
  daemon: {
    ask: 'Is my computer connected?',
    follow: ['Why is Chrome not connected?', 'How do I install the daemon?'],
    md: () =>
      `${did('Checking the daemon on this computer and the Chrome extension')}\n\nThe daemon is what lets me use your files, a terminal, routines and Chrome. This is how it stands and what to do next; I check again by myself every few seconds.\n\n${fence('zod-daemon')}`,
  },
  update: {
    ask: 'Check for updates',
    follow: /** @type {(string | { label: string, key: string, run: () => unknown })[]} */ ([
      'What changed in the last version?',
    ]), // chatPanels.js swaps in the answer Zod gives itself, from the release notes
    md: () =>
      `${did('Comparing the version you run with the newest one')}\n\nThis is the version you run and whether a newer one is out. Installing reloads the page and keeps your chats and settings.\n\n${fence('zod-update')}`,
  },
  usage: {
    ask: 'Show my usage',
    follow: ['Which day was my busiest?'],
    md: () =>
      `${did('Counting the messages in your chats, day by day')}\n\nHere is how much we have talked.\n\n${fence('zod-usage')}`,
  },
  search: {
    ask: 'Search my chats',
    follow: ['Find the chat where I set up a routine'],
    md: () =>
      `${did('Listing your chats, newest first')}\n\nPress a chat to open it. To look for something inside your chats, tell me what to look for and I will search them for you.\n\n${fence('zod-search')}`,
  },
  session: {
    ask: 'What will you use for my next message?',
    follow: ['Switch to Auto', 'Use a different model'],
    md: () =>
      `${did('Reading the folder, model and mode in use')}\n\nThree things decide how I work on your next message: **the folder** I can read and change, **the model** that thinks, and **the mode**. In *Ask* I check with you before I change anything; in *Auto* I just do it. Change any of them here, or tell me; each time I say what I did.\n\n${fence('zod-session')}`,
  },
  settings: {
    ask: 'Open my settings',
    follow: ['Switch to dark mode', 'Change my wallpaper', 'Turn off sound effects'],
    md: (only) => {
      const secs = setSchema().filter((s) => s.rows?.length && (!only || only === '*' || s.id === only))
      const intro =
        only && only !== '*'
          ? `${did('Reading those settings')}\n\nHere they are. Change anything with the controls, or tell me what you want, and I will confirm each change in this chat.`
          : `${did('Reading your settings and grouping them by what they do')}\n\nThere are ${secs.length} groups, each with what it is for. Every change you make, here or by telling me, is done at once, and I say in this chat what I did: done, a problem, or something to know.`
      const body = secs
        .map(
          (s) =>
            `### ${s.title}\n\n${s.desc ? `${s.desc}\n\n` : ''}${fence('zod-settings', { section: s.id })}${s.id === 'theme' ? `\n\n${fence('zod-themes')}` : ''}`,
        )
        .join('\n\n')
      return `${intro}\n\n${body}\n\nThat is everything. Anything you change takes effect right away and is saved. Want me to change something?`
    },
  },
}

export const TITLES = {
  notifications: 'Notifications',
  routines: 'Routines',
  connectors: 'Connectors',
  home: 'Everything',
  folder: 'Choose a folder',
  model: 'Choose a model',
  wallpaper: 'Wallpaper',
  shortcuts: 'Keyboard shortcuts',
  update: 'Updates',
  daemon: 'Computer and Chrome',
  usage: 'Usage',
  search: 'Search',
  session: 'Folder, model and mode',
  settings: 'Settings',
}
