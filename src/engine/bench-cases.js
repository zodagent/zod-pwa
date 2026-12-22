// Decisions Zod makes, as the decision model sees them: a StateView, and what a correct decision is. Kinds:
//   gate      words or action? (a question needs write_words / plain words; a change needs a capability)
//   tool      which capability fits
//   result    the last call failed or worked: what next
//   finish    the work is done
// Grow this file from real traces (state/experience/*.jsonl): each line there is a state, a decision and what came of it.
const view = (objective, extra = {}) => ({
  objective,
  turn: 1,
  mode: { attended: true, planMode: false, readOnly: false, yolo: false, source: 'ui' },
  budget: { callsLeft: 190 },
  history: [],
  last: null,
  pending: { answer: false },
  routines: [],
  shortlist: [
    { id: 'files_list', summary: 'List the files in a folder.', risk: 'read' },
    { id: 'files_read', summary: 'Read a file.', risk: 'read' },
    { id: 'routine_run', summary: 'Run a short program against zod: files, terminal, browser, web.', risk: 'exec' },
    { id: 'web_search', summary: 'Search the web.', risk: 'external' },
  ],
  context: { tokens: 1200, window: 128000 },
  ...extra,
})
const talk = [
  'what is the capital of france',
  'thanks, that was great',
  'explain how embeddings work',
  'hello there',
  'why is the sky blue',
  'can you tell me a joke',
  'who invented the telephone',
  'summarise the plot of hamlet',
]
const files = [
  ['list the files in workspace', 'files_list'],
  ['show me what is in the memory folder', 'files_list'],
  ['read workspace/settings.json', 'files_read'],
  ['open the file notes.md and tell me what it says', 'files_read'],
]
const programs = [
  'run df -h and tell me the free space',
  'save "buy milk" to notes.txt',
  'every morning at 8 list late orders',
  'open youtube.com in the browser',
  'copy hello to the clipboard',
]
const web = ['search the web for the height of mount everest', 'look up the weather in karachi']

export const CASES = [
  ...talk.map((t) => ({ kind: 'gate', state: view(t), expect: { any: ['write_words', 'finish', 'words'] } })),
  ...files.map(([t, cap]) => ({ kind: 'tool', state: view(t), expect: { any: [cap] } })),
  ...programs.map((t) => ({
    kind: 'tool',
    state: view(t),
    expect: { any: ['routine_run', 'delegate_call', 'ask_person'] },
  })),
  ...web.map((t) => ({
    kind: 'tool',
    state: view(t),
    expect: { any: ['web_search', 'routine_run', 'delegate_call'] },
  })),
  {
    kind: 'result',
    state: view('list the files in workspace', {
      history: [{ seq: 4, kind: 'act', gist: 'files_list {"path":"workspace"}' }],
      last: { ok: false, kind: 'act', text: 'no such folder: workspace' },
    }),
    expect: { any: ['files_list', 'finish', 'ask_person', 'routine_run', 'files_read'] }, // after a failed first try, another way in is as good as a retry
  },
  {
    kind: 'result',
    state: view('read notes.md', {
      history: [{ seq: 4, kind: 'act', gist: 'files_read {"path":"notes.md"}' }],
      last: { ok: false, kind: 'act', text: 'Failed: permission denied' },
    }),
    expect: { any: ['finish', 'ask_person'] },
  },
  {
    kind: 'finish',
    state: view('list the files in workspace', {
      history: [{ seq: 4, kind: 'act', gist: 'files_list {}' }],
      last: { ok: true, kind: 'act', text: '["chats/","routines/"]' },
    }),
    expect: { any: ['finish', 'write_words', 'words'] },
  },
  {
    kind: 'finish',
    state: view('explain embeddings', {
      pending: { answer: true },
      last: { ok: true, kind: 'generate', text: 'Embeddings are vectors.' },
    }),
    expect: { any: ['finish', 'words'] },
  },
]
