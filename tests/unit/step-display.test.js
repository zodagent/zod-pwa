import { expect, test } from 'bun:test'
import { batchGist, batchSteps } from '../../src/client/three/canvas/batchSteps.js'
import { capLines, commandResult } from '../../src/client/three/canvas/commandOut.js'
import { changeOf, diffRows, filesWord, splitPath, summarize } from '../../src/client/three/canvas/fileChanges.js'
import { SP } from '../../src/client/three/canvas/rhythm.js'
import { gistOf } from '../../src/client/three/canvas/toolPlainText.js'
import { toolVerb } from '../../src/client/three/canvas/toolWords.js'
import { wrapColumns } from '../../src/client/three/canvas/wideText.js'
import { zodChange } from '../../src/client/three/canvas/zodChanges.js'

const call = (name, args = {}, extra = {}) => ({ name, args, status: 'success', ...extra })

test('every gap and height of the step display is a multiple of 4 px', () => {
  for (const [k, v] of Object.entries(SP)) expect([k, v % 4]).toEqual([k, 0])
})

test('a diff trims what both texts share, keeps one line of context, and counts what changed', () => {
  const d = diffRows('a\nb\nc\nd\ne', 'a\nb\nX\nY\nd\ne')
  expect(d.add).toBe(2)
  expect(d.del).toBe(1)
  expect(d.rows.map((r) => r.sign + r.s)).toEqual([' b', '-c', '+X', '+Y', ' d'])
  expect(diffRows('same', 'same')).toMatchObject({ add: 0, del: 0 })
  expect(diffRows('', 'one\ntwo\n')).toMatchObject({ add: 2, del: 0 })
})

test('a call that changes files says what it did to which file, with +N −M', () => {
  const w = changeOf(
    call('fs_write', { path: 'notes/plan.md', content: 'one\ntwo\nthree\n' }, { result: 'created notes/plan.md' }),
  )
  expect(w).toMatchObject({ path: 'notes/plan.md', status: 'created', add: 3, del: 0 })
  expect(w.rows[0]).toEqual({ sign: '+', s: 'one', no: 1 })
  expect(changeOf(call('fs_write', { path: 'a.txt', content: 'x' }, { result: 'ok' })).status).toBe('wrote')
  const e = changeOf(
    call('edit_file', { path: 'src/a.js', old_string: 'let a = 1', new_string: 'let a = 2\nlet b = 3' }),
  )
  expect(e).toMatchObject({ status: 'edited', add: 2, del: 1 })
  expect(changeOf(call('fs_delete', { path: 'old.txt' }))).toMatchObject({ status: 'deleted', add: 0, del: 0 })
  expect(changeOf(call('fs_move', { from: 'a.txt', to: 'b/a.txt' }))).toMatchObject({
    status: 'moved',
    path: 'b/a.txt',
    from: 'a.txt',
  })
  expect(changeOf(call('fs_read', { path: 'a.txt' }))).toBe(null)
  expect(changeOf(call('browser_open', { url: 'https://x.dev' }))).toBe(null)
})

test('the step line of an edit says its lines; the reply summary counts files, not calls', () => {
  expect(toolVerb(call('fs_write', { path: 'x/plan.md', content: 'a\nb' }, { result: 'created' }))).toMatchObject({
    verb: 'Created',
    subj: 'plan.md',
    kind: 'edit',
    stat: { add: 2, del: 0 },
  })
  expect(toolVerb(call('edit_file', { path: 'a.js', old_string: 'x', new_string: 'y\nz' }))).toMatchObject({
    verb: 'Edited',
    stat: { add: 2, del: 1 },
  })
  const list = [
    call('fs_write', { path: 'a.md', content: 'one\ntwo' }, { result: 'created' }),
    call('edit_file', { path: 'src/b.js', old_string: 'p', new_string: 'q' }),
    call('edit_file', { path: 'src/b.js', old_string: 'r', new_string: 's\nt' }), // the same file twice is one file
    call('fs_write', { path: 'bad.md', content: 'x' }, { status: 'error' }), // a failed call changed nothing
    call('fs_mkdir', { path: 'newdir' }), // a folder is not a file changed
    call('fs_delete', { path: 'gone.txt' }),
  ]
  const s = summarize(list)
  expect(s.files.map((f) => f.path)).toEqual(['a.md', 'src/b.js', 'gone.txt'])
  expect(s).toMatchObject({ add: 5, del: 2 })
  expect(s.files[1]).toMatchObject({ add: 3, del: 2 })
  expect(filesWord(3)).toBe('3 files changed')
  expect(filesWord(1)).toBe('1 file changed')
  expect(splitPath('src/client/a.js')).toEqual({ name: 'a.js', dir: 'src/client' })
  expect(summarize([call('fs_read', { path: 'a' })]).files).toEqual([])
})

test('a command result is a terminal: the exit code as a word, the output as lines, capped with a count held back', () => {
  expect(commandResult('', { output: 'a\nb', exitCode: 0 })).toMatchObject({
    exit: 0,
    word: 'exit 0',
    failed: false,
    out: 'a\nb',
  })
  expect(commandResult('', { stdout: 'x', stderr: 'boom', exitCode: 2 })).toMatchObject({
    word: 'exit 2',
    failed: true,
    out: 'x\nboom',
  })
  expect(commandResult('plain text', null, false)).toMatchObject({ exit: null, word: '', out: 'plain text' })
  expect(commandResult('Error: nope', null, true)).toMatchObject({ word: 'failed', failed: true })
  expect(commandResult('(done)', null)).toMatchObject({ out: '' })
  const all = Array.from({ length: 30 }, (_, i) => `line ${i}`)
  expect(capLines(all, 12, false)).toMatchObject({ hidden: 18 })
  expect(capLines(all, 12, false).shown).toHaveLength(12)
  expect(capLines(all, 12, true)).toMatchObject({ hidden: 0 })
})

test('a browser batch is one readable line per sub-step, with how each went', () => {
  const args = {
    steps: [
      { op: 'open', url: 'https://www.google.com/maps' },
      { op: 'wait', timeoutSec: 3 },
      { op: 'screenshot' },
      { op: 'click', target: 'Send' },
    ],
  }
  const parsed = {
    steps: [
      { ok: true, op: 'browser_open', result: { after: { title: 'Google Maps' } }, step: 1 },
      { ok: true, op: 'browser_wait', result: {}, step: 2 },
      { ok: false, op: 'browser_screenshot', error: 'no tab to capture', step: 3 },
    ],
    stopped: true,
  }
  const s = batchSteps('browser_batch', args, parsed)
  expect(s.map((x) => x.text)).toEqual(['Opened www.google.com', 'Waited 3s', 'Took a screenshot', 'Clicked Send'])
  expect(s.map((x) => x.state)).toEqual(['ok', 'ok', 'failed', 'notrun'])
  expect(s[0].note).toBe('“Google Maps”')
  expect(s[2].note).toBe('no tab to capture')
  expect(batchGist(s)).toBe('4 steps: 2 worked, 1 failed')
  expect(batchSteps('browser_batch', { steps: [{ op: 'list_tabs' }] }, null)[0]).toMatchObject({
    text: 'Listed the tabs',
    state: 'unknown',
  })
  expect(batchSteps('computer_batch', { steps: [{ op: 'click', name: 'Open' }] }, null)[0].text).toBe(
    'Clicked on the screen Open',
  )
  expect(batchSteps('browser_batch', {}, null)).toEqual([])
  // the batch's own line: one step is that step in words; several are a trail
  expect(toolVerb(call('browser_batch', { steps: [{ op: 'open', url: 'https://github.com/x' }] }))).toMatchObject({
    verb: 'Opened',
    subj: 'github.com',
  })
  expect(toolVerb(call('browser_batch', args))).toMatchObject({ verb: 'Ran 4 browser steps' })
  expect(toolVerb(call('run_script', { steps: [{ op: 'wait' }, { op: 'wait' }] })).verb).toBe('Ran a script')
})

test("Zod's own edits are a before -> after, with the old value taken from what the tool answered", () => {
  const c = zodChange(
    'zod_settings',
    { op: 'set', key: 'appearance', value: 'dark' },
    'appearance is now dark (it was light: to undo, set it back to that)',
  )
  expect(c).toMatchObject({ title: 'appearance', add: 1, del: 1 })
  expect(c.rows).toEqual([
    { sign: '-', s: 'light' },
    { sign: '+', s: 'dark' },
  ])
  expect(zodChange('zod_settings', { op: 'set', key: 'sound', value: 'off' }, 'sound is now off').rows).toEqual([
    { sign: '+', s: 'off' },
  ]) // the old value is not known
  const r = zodChange(
    'zod_settings',
    { op: 'reset', key: 'codeFont' },
    'codeFont is back to its default (13); it was 15',
  )
  expect(r.rows).toEqual([
    { sign: '-', s: '15' },
    { sign: '+', s: '13' },
  ])
  expect(zodChange('chat_manage', { op: 'rename', title: 'System specs' }, 'rename done').rows).toEqual([
    { sign: '+', s: 'System specs' },
  ])
  expect(zodChange('chat_manage', { op: 'move', folder: '~/Downloads' }, 'move done')).toMatchObject({
    title: 'folder',
  })
  expect(zodChange('connectors_manage', { op: 'connect', id: 'github' }, 'ok').rows).toEqual([
    { sign: '-', s: 'not connected' },
    { sign: '+', s: 'connected' },
  ])
  const lib = zodChange(
    'library_manage',
    { op: 'save', kind: 'skill', name: 'plan', description: 'Turn a goal into steps.', body: 'Step one\nStep two\n' },
    'saved',
  )
  expect(lib).toMatchObject({ title: 'skill plan', add: 3, del: 0 })
  expect(zodChange('library_manage', { op: 'remove', kind: 'agent', name: 'planner' }, 'removed').rows).toEqual([
    { sign: '-', s: 'planner' },
  ])
  expect(zodChange('notifications_manage', { op: 'clear' }, 'cleared 133 notifications').rows).toEqual([
    { sign: '-', s: '133 notifications' },
    { sign: '+', s: 'none' },
  ])
  expect(zodChange('memory_remember', { name: 'prefs', note: 'short answers' }, 'kept').title).toBe('note prefs')
  expect(zodChange('fs_read', { path: 'a' }, 'x')).toBe(null)
  expect(zodChange('zod_settings', { op: 'get' }, 'x')).toBe(null)
  // and the step line says it in a sentence
  expect(
    toolVerb(
      call(
        'zod_settings',
        { op: 'set', key: 'appearance', value: 'dark' },
        { result: 'appearance is now dark (it was light: to undo, set it back to that)' },
      ),
    ),
  ).toMatchObject({ verb: 'Changed', subj: 'appearance  light → dark' })
  expect(toolVerb(call('chat_manage', { op: 'rename', title: 'System specs' }))).toMatchObject({
    verb: 'Renamed the chat',
    subj: '→ “System specs”',
  })
})

test('a web page or a search is one line of gist', () => {
  expect(gistOf('', { title: 'Docs', text: 'How to install the daemon.' })).toBe('Docs · How to install the daemon.')
  expect(gistOf('', { results: [{ title: 'First hit' }, { title: 'Second' }] })).toBe('2 results  ·  First hit')
  expect(gistOf('just text', null)).toBe('just text')
})

test('a failed command shows its error, and a long one breaks between words', () => {
  expect(commandResult('', { error: '/nope is not a folder' }, true).out).toBe('/nope is not a folder')
  expect(wrapColumns('git status --short && git log', 20)).toEqual(['git status --short', '&& git log'])
  expect(wrapColumns('x'.repeat(25), 10).map((l) => l.length)).toEqual([10, 10, 5])
})
