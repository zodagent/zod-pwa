import { expect, test } from 'bun:test'
import {
  appStatus,
  countLine,
  lastLine,
  plainResult,
  relayTab,
  routinesFromRelays,
  stepsOf,
  whenLine,
} from '../../src/client/three/canvas/relayWords.js'

const NOW = Date.parse('2026-12-31T05:00:00Z')
const relay = {
  id: 'mail',
  title: 'Mail',
  what: 'mail me',
  when: 'daily 08:00',
  schedule: { mode: 'daily', days: [], time: '08:00' },
  nextRun: '2026-12-31T08:00:00Z',
  on: true,
  apps: [{ id: 'github', name: 'GitHub', kind: 'app', status: 'connected' }],
  last: { status: 'ok', startedAt: '2026-12-31T03:00:00Z', finishedAt: '2026-12-31T03:00:01Z', result: '"3 sent"' },
}

test('the old page names and the tab open_page adds all land on the right tab', () => {
  expect(['Routines', 'relays', 'Connectors'].map((p) => relayTab(p))).toEqual(['relays', 'relays', 'apps'])
  expect(relayTab('Routines', 'apps')).toBe('apps')
  expect(relayTab('Settings')).toBeNull()
})

test('a card says when it runs and how it last went, also before the first run and when off', () => {
  expect(whenLine(relay, NOW)).toBe('Daily 08:00 · next in 3h')
  expect(whenLine({ ...relay, on: false, nextRun: '' }, NOW)).toBe('Off · daily 08:00')
  expect(whenLine({ on: true, when: 'by hand', nextRun: '' }, NOW)).toBe('By hand')
  expect(lastLine(relay, NOW)).toBe('Worked 2h ago: 3 sent')
  expect(lastLine({ last: null }, NOW)).toBe('Has not run yet')
  expect(plainResult('"cut sho')).toBe('cut sho')
  expect(plainResult('null')).toBe('')
  expect(countLine({ on: 3 })).toBe('3 relays on')
  expect(countLine(undefined)).toBe('')
  expect(appStatus({ kind: 'app', status: 'missing' })[0]).toBe('Not connected')
})

test('steps are the tools the script calls, in order, with the app named', () => {
  const src = `// daily — zod.not.this()
async () => { const a = await zod.call('github__list_issues'); await zod.fs.read({}); return tool("browser_open") }`
  expect(stepsOf(src, relay.apps)).toEqual([
    { app: 'GitHub', does: 'list issues' },
    { app: 'Fs', does: 'read' },
    { app: 'Browser', does: 'open' },
  ])
  expect(stepsOf('')).toEqual([])
})

test('relays read as routines for the rest of the window', () => {
  expect(routinesFromRelays([relay])[0]).toMatchObject({ id: 'mail', on: true, status: 'done', mode: 'daily' })
  expect(routinesFromRelays([{ ...relay, last: null }])[0]).toMatchObject({ status: 'idle', lastRunAt: null })
})
