import { describe, expect, test } from 'bun:test'
import {
  comboOf,
  normalizeKeys,
  parseShortcuts,
  reserved,
  shortcutProblem,
  withShortcut,
} from '../../src/shared/shortcuts.js'

const sc = (over = {}) => ({
  id: 'brief',
  keys: 'ctrl+shift+m',
  label: 'Morning briefing',
  action: { type: 'prompt', text: 'Brief me', send: true },
  ...over,
})

describe('key combinations', () => {
  test('any way of writing one becomes the same words; a bare key is not a shortcut', () => {
    expect(normalizeKeys('ctrl+shift+m')).toBe('Ctrl Shift M')
    expect(normalizeKeys('Shift Cmd M')).toBe('Ctrl Shift M')
    expect(normalizeKeys('alt  up')).toBe('Alt Up')
    expect(normalizeKeys('Ctrl+,')).toBe('Ctrl ,')
    expect(normalizeKeys('ctrl f5')).toBe('Ctrl F5')
    expect(normalizeKeys('m')).toBe('')
    expect(normalizeKeys('shift m')).toBe('') // Shift alone still types a letter
    expect(normalizeKeys('ctrl m n')).toBe('')
    expect(normalizeKeys('')).toBe('')
  })

  test('a key press makes the same words', () => {
    expect(comboOf({ ctrlKey: true, shiftKey: true, key: 'm' })).toBe('Ctrl Shift M')
    expect(comboOf({ metaKey: true, key: 'ArrowUp' })).toBe('Ctrl Up')
    expect(comboOf({ altKey: true, key: ' ' })).toBe('Alt Space')
    expect(comboOf({ key: 'm' })).toBe('')
  })

  test('what Zod and the browser already use is reserved', () => {
    for (const k of ['Ctrl K', 'ctrl+,', 'Alt N', 'Ctrl 3', 'Ctrl W', 'Ctrl Shift T', 'Alt F4'])
      expect(reserved(k)).toBe(true)
    expect(reserved('Ctrl Shift M')).toBe(false)
  })
})

describe('a shortcut', () => {
  test('is checked, with the reason in words', () => {
    expect(shortcutProblem(sc())).toBe('')
    expect(shortcutProblem(sc({ id: 'Bad Id' }))).toMatch(/id/)
    expect(shortcutProblem(sc({ label: ' ' }))).toMatch(/label/)
    expect(shortcutProblem(sc({ keys: 'm' }))).toMatch(/Ctrl or Alt/)
    expect(shortcutProblem(sc({ keys: 'Ctrl K' }))).toMatch(/already used/)
    expect(shortcutProblem(sc({ action: { type: 'prompt', text: '' } }))).toMatch(/text/)
    expect(shortcutProblem(sc({ action: { type: 'open', page: 'Nowhere' } }))).toMatch(/one of/)
    expect(shortcutProblem(sc({ action: { type: 'routine', id: 'late-orders' } }))).toBe('')
    expect(shortcutProblem(sc({ action: { type: 'wipe' } }))).toMatch(/prompt, routine or open/)
  })

  test('adding replaces the same id, and refuses keys another one has', () => {
    const one = withShortcut([], sc())
    expect(one).toEqual([
      {
        id: 'brief',
        keys: 'Ctrl Shift M',
        label: 'Morning briefing',
        action: { type: 'prompt', text: 'Brief me', send: true },
      },
    ])
    const changed = withShortcut(one, sc({ label: 'Brief' }))
    expect(changed.map((x) => x.label)).toEqual(['Brief'])
    expect(() => withShortcut(one, sc({ id: 'other' }))).toThrow(/already "Morning briefing"/)
    expect(withShortcut(one, sc({ id: 'other', keys: 'Ctrl Alt J' }))).toHaveLength(2)
  })

  test('a file keeps only what is valid, each combination once', () => {
    const text = JSON.stringify({ shortcuts: [sc(), sc({ id: 'dup' }), sc({ id: 'bad', keys: 'Ctrl K' }), 'junk'] })
    expect(parseShortcuts(text).map((x) => x.id)).toEqual(['brief'])
    expect(parseShortcuts('{ half')).toEqual([])
    expect(parseShortcuts(null)).toEqual([])
  })
})
