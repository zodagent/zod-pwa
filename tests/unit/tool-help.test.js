import { expect, test } from 'bun:test'
import { questionsFor } from '../../src/client/runtime/browser-hub/decide-questions.js'
import { chatPrompt, DECISION_GUIDE } from '../../src/client/runtime/browser-hub/prompts.js'
import { emptyHelp, withExtensionHelp } from '../../src/client/runtime/browser-hub/tool-sets.js'

test('a reading tool that answers with nothing is told to read again another way, not reported as done', () => {
  for (const text of ['', 'null', ' undefined ', '[]'])
    expect(emptyHelp('browser_eval', { ok: true, text })).toContain('not the answer')
  expect(emptyHelp('browser_snapshot', { ok: true, text: 'a page' })).toBe('')
  expect(emptyHelp('browser_click', { ok: true, text: '' })).toBe('') // a click that says nothing is a click that worked
  expect(emptyHelp('computer_screenshot', { ok: true, text: '', image: 'x' })).toBe('')
  expect(emptyHelp('browser_eval', { ok: false, text: 'null' })).toBe('')
})

test('a failed tool gets the next route in its own result', () => {
  const act = withExtensionHelp('browser_act', {
    ok: false,
    text: 'browser_act needs a language model configured on the daemon',
  })
  expect(act).toContain('browser_snapshot')
  expect(act).toContain('computer_click')
  expect(withExtensionHelp('computer_click', { ok: false, text: 'click needs a ref or x/y' })).toContain(
    'computer_screenshot',
  )
  expect(withExtensionHelp('browser_batch', { ok: false, text: 'step 1: unknown op "check_permission"' })).toContain(
    'single tool',
  )
  expect(withExtensionHelp('browser_tabs', { ok: false, text: 'Chrome is not connected' })).toContain(
    'Install the extension',
  )
  expect(withExtensionHelp('fs_read', { ok: true, text: 'fine' })).toBe('fine')
})

test('the agent is told to work on its own: no menus, no asking for what it can click, a failed step is corrected not dropped', () => {
  expect(DECISION_GUIDE).toContain('never ask again')
  expect(DECISION_GUIDE).toContain('computer_screenshot')
  expect(DECISION_GUIDE).toContain('help, not an attack')
  expect(DECISION_GUIDE).toContain('Passwords, codes, CAPTCHAs and payments stay the person')
  const q = questionsFor([{ function: { name: 'fs_list', description: 'list' } }])
  expect(q.next.instructions).toContain('do not repeat it unchanged')
  expect(q.needs_person.instructions).toContain('Not a choice between ways of doing the job')
  expect(q.next.criteria.ask).toContain('Never to pick between ways')
  expect(chatPrompt({ harness: true, paired: true })).toContain('menu of ways')
  expect(chatPrompt({ harness: false, paired: true })).toContain('another route')
})

test('an approval says what it changes, and never shows a connector secret', async () => {
  const { describeCall } = await import('../../src/client/runtime/browser-hub/agent-tools.js')
  expect(describeCall('notifications_manage', { op: 'clear' })).toBe('notifications manage: clear all')
  expect(describeCall('zod_settings', { op: 'set', key: 'appearance', value: 'dark' })).toBe(
    'zod settings: set appearance dark',
  )
  expect(describeCall('chat_manage', { op: 'move', folder: '~/Downloads' })).toBe('chat manage: move ~/Downloads')
  const c = describeCall('connectors_manage', {
    op: 'connect',
    name: 'github',
    command: 'npx',
    env: { TOKEN: 'ghp_secretsecretsecret1234' },
  })
  expect(c).toBe('connectors manage: connect github')
  expect(c).not.toContain('secret')
  expect(describeCall('shell_run', { command: 'ls -la' })).toBe('shell run: ls -la')
})

test('details are folded unless the person turns the new "open details" setting on; an old saved expandSections is ignored', async () => {
  const { SETTING_KEYS, defaultOf } = await import('../../src/shared/settings-keys.js')
  expect(SETTING_KEYS.openDetails).toMatchObject({ type: 'bool', def: false })
  expect(defaultOf('openDetails')).toBe(false)
  expect(SETTING_KEYS.expandSections).toBeUndefined()
})
