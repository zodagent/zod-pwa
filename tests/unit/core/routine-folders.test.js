// Routine folders: a folder of plain text and code. Prove the words reach the prompt, any number can be on, `off` only narrows, and every change can be undone.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { scopeData } from '../fixtures/scope-data.js'

const dir = mkdtempSync(join(tmpdir(), 'zod-routine-folders-'))
const scope = scopeData(dir)
const m = await import('../../../src/server/core/routine-folders.js')
const { activeText } = await import('../../../src/server/core/routine-folders.js')
const { policyOf, setPolicy } = await import('../../../src/server/agent/tool-policy.js')
scope.loaded()

const REVIEW =
  '---\nname: Review\nwhen: reviewing a change\noff: terminal_run, files_write\n---\n\nRead the diff first. Never edit.\n'

beforeAll(scope.enter)
afterAll(() => {
  scope.leave()
  rmSync(dir, { recursive: true, force: true })
})
beforeEach(() => {
  for (const x of m.listFolders()) m.removeFolder(x.name)
})

describe('routine folders', () => {
  test('save, list and read a routine folder', () => {
    m.saveFolder('review', REVIEW)
    expect(m.listFolders()).toEqual([
      {
        name: 'review',
        title: 'Review',
        when: 'reviewing a change',
        runs: '',
        schedule: null,
        off: ['terminal_run', 'files_write'],
        hooks: [],
        commands: [],
        tools: [],
        on: true,
      },
    ])
    expect(m.readFolder('review').body).toBe('Read the diff first. Never edit.')
  })

  test('names, size and empty text are refused', () => {
    expect(() => m.saveFolder('../x', REVIEW)).toThrow()
    expect(() => m.saveFolder('Bad Name', REVIEW)).toThrow()
    expect(() => m.saveFolder('big', 'x'.repeat(9000))).toThrow(/at most/)
    expect(() => m.saveFolder('empty', '  ')).toThrow()
  })

  test('the routines that are on add their words to the prompt, together; none on changes nothing', () => {
    expect(activeText()).toBeFalsy()
    m.saveFolder('review', REVIEW)
    m.saveFolder('calm', '---\nname: Calm\n---\nShort answers.')
    const text = activeText()
    expect(text).toContain('Routine: Review')
    expect(text).toContain('Routine: Calm') // several are on at once
    m.setOn('review', false)
    expect(activeText()).not.toContain('Review')
    m.setOn('calm', false)
    expect(activeText()).toBeFalsy()
  })

  test("off only narrows: a listed tool is off, the rest keep the person's setting", () => {
    setPolicy({ files_read: 'allow', terminal_run: 'allow' })
    m.saveFolder('review', REVIEW)
    expect(policyOf('terminal_run')).toBe('off')
    expect(policyOf('files_read')).toBe('allow')
    m.setOn('review', false)
    expect(policyOf('terminal_run')).toBe('allow')
  })

  test('a routine that is removed is not on; a schedule that is not one is refused', () => {
    m.saveFolder('review', REVIEW)
    m.removeFolder('review')
    expect(m.onFolders()).toEqual([])
    expect(m.activeText()).toBe('')
    expect(() => m.saveFolder('later', '---\nname: Later\nruns: whenever\n---\nw')).toThrow(/not a schedule/)
    m.saveFolder('later', '---\nname: Later\nruns: weekdays 09:00\n---\nw')
    expect(m.readFolder('later').schedule).toBeTruthy()
  })

  test('undo brings back the earlier version, a removed routine, and removes a new one', () => {
    m.saveFolder('undoer', REVIEW)
    m.saveFolder('undoer', `${REVIEW}\nMore words.`)
    m.undoFolder('undoer')
    expect(m.readFolder('undoer').body).toBe('Read the diff first. Never edit.')
    m.removeFolder('undoer')
    expect(m.readFolder('undoer')).toBeNull()
    m.undoFolder('undoer')
    expect(m.readFolder('undoer')).not.toBeNull()
    m.undoFolder('undoer') // undoes the first save: it was new
    expect(m.readFolder('undoer')).toBeNull()
    expect(() => m.undoFolder('undoer')).toThrow(/nothing to undo/)
  })

  test('every change leaves a readable line, and the prompt text is capped', () => {
    m.saveFolder('long', `${REVIEW}${'word '.repeat(1500)}`)
    m.setOn('long', true, { by: 'zod' })
    expect(m.folderLog('long').map((l) => l.split(' ').slice(1).join(' '))).toEqual([
      'person saved (7611 bytes)',
      'zod turned on',
    ])
    expect(m.activeText().length).toBeLessThanOrEqual(4000)
  })
})
