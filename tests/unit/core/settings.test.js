import { expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fromFrontmatter, toFrontmatter } from '../../../src/shared/frontmatter.js'

const data = process.env.ZOD_DATA_DIR
const S = await import('../../../src/server/core/settings.js')
const N = await import('../../../src/server/core/notifications.js')

test('a header round-trips scalars exactly, including text that looks like another type', () => {
  const doc = {
    a: 'plain words',
    b: 'true',
    c: '42',
    d: '',
    e: ' padded ',
    f: 'line\nbreak',
    g: true,
    h: 7.5,
    i: null,
    j: { nested: [1, 'two', { three: 3 }] },
    k: ['x', 'y'],
    l: '{not json',
  }
  const text = toFrontmatter(doc)
  expect(text).toStartWith('---\na: plain words\n')
  expect(fromFrontmatter(text).data).toEqual(doc)
})

test('settings are readable one JSON object in workspace/settings.json', () => {
  S.saveSettings({
    theme: 'night',
    fontSize: 14,
    yolo: false,
    tiers: { read: 'allow', write: 'ask' },
    list: ['a', 'b'],
  })
  const text = readFileSync(join(data, 'workspace', 'settings.json'), 'utf8')
  expect(Object.keys(JSON.parse(text))).toEqual(['fontSize', 'list', 'theme', 'tiers', 'yolo'])
  expect(S.appSettings()).toEqual({
    theme: 'night',
    fontSize: 14,
    yolo: false,
    tiers: { read: 'allow', write: 'ask' },
    list: ['a', 'b'],
  })
})

test('a secret is one file in the private config folder and never in the workspace, the state or the public settings', () => {
  S.saveSettings({ theme: 'night', llmApiKey: 'sk-test-0123456789abcdef', search: { apiKey: 'k-nested-secret-value' } })
  expect(readFileSync(join(`${data}.config`, 'secrets', 'llmApiKey.txt'), 'utf8').trim()).toBe(
    'sk-test-0123456789abcdef',
  )
  expect(JSON.parse(readFileSync(join(`${data}.config`, 'secrets', 'search.json'), 'utf8'))).toEqual({
    apiKey: 'k-nested-secret-value',
  })
  const ws = readFileSync(join(data, 'workspace', 'settings.json'), 'utf8')
  expect(ws).not.toContain('sk-test')
  expect(ws).not.toContain('k-nested')
  expect(ws).not.toContain('llmApiKey')
  expect(S.appSettings().llmApiKey).toBe('sk-test-0123456789abcdef')
  expect(S.publicSettings()).toEqual({ theme: 'night' })
  // a value shaped like a key is private even under an innocent name
  S.updateSettings((s) => ({ ...s, note: 'ghp_abcdefghijklmnopqrstuvwxyz0123' }))
  expect(existsSync(join(`${data}.config`, 'secrets', 'note.txt'))).toBe(true)
  // clearing a key removes its file
  S.updateSettings(({ llmApiKey: _gone, ...rest }) => rest)
  expect(existsSync(join(`${data}.config`, 'secrets', 'llmApiKey.txt'))).toBe(false)
  expect(readdirSync(join(data, 'workspace')).filter((n) => n !== 'settings.json')).not.toContain('private')
})

test('notifications are files, newest first, and read, dismiss and clear change the files', () => {
  N.notificationsOp({ op: 'clear' })
  N.notificationsOp({ op: 'add', item: { id: 'n-1', title: 'First', body: 'the text', at: 1000 } })
  N.notificationsOp({ op: 'add', item: { id: 'n-2', title: 'Second', at: 2000, tone: 'error' } })
  const file = readFileSync(join(data, 'workspace', 'notifications', 'n-1.json'), 'utf8')
  expect(JSON.parse(file)).toMatchObject({ title: 'First', body: 'the text' })
  expect(N.readNotifications().map((n) => n.id)).toEqual(['n-2', 'n-1'])
  N.notificationsOp({ op: 'read', id: 'n-1' })
  expect(readFileSync(join(data, 'workspace', 'notifications', 'n-1.json'), 'utf8')).toContain('"read": true')
  N.notificationsOp({ op: 'dismiss', id: 'n-2' })
  expect(readdirSync(join(data, 'workspace', 'notifications'))).toEqual(['n-1.json'])
  expect(N.readNotifications()[0]).toMatchObject({ id: 'n-1', title: 'First', body: 'the text', read: true })
})
