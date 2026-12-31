import { G } from './shared.js'

/* ---------- full-page places: header, place switcher, intro splash ---------- */
export const PLACES = [
  [
    'Relays',
    'relay',
    'What Zod does on its own',
    'Work Zod repeats for you with your connected apps.',
    ['Zod makes a relay from one sentence.', 'See every run, and turn any relay off.', 'Chats can use your apps too.'],
  ],
  [
    'Connectors',
    'plug',
    'Connect apps and tools',
    'MCP servers and the tools the agent can use.',
    [
      'Add a connector in one click, or paste your own server.',
      'Decide per connector: Allow, Ask me or Block.',
      'Everything stays on this device.',
    ],
  ],
  [
    'Routines',
    'clock',
    'What Zod does on its own',
    'Work Zod repeats on a timetable, with a calendar, runs and ready-made ideas.',
    [
      'Zod writes a routine from one sentence.',
      'Routines with a script run with no model, so they cost nothing.',
      'Watch every run and turn any routine off.',
    ],
  ],
  [
    'Updates',
    'bell',
    'Notifications',
    'Finished runs, warnings and anything that needs you, in one list.',
    ['Filter by unread or errors.', 'Open one to act on it.', 'Mark everything read.'],
  ],
  [
    'Details',
    'list',
    'This chat and what was sent',
    'The folder, the model, what the agent can reach, what is running, and what went to the model with each message.',
    ['The work folder.', 'Models and modes.', 'Files and tasks.'],
  ],
]

export const placeInfo = (n) => PLACES.find((p) => p[0] === n)

Object.assign(G, { PLACES })
