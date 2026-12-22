// What could be installed, from the catalog on this computer: no network, no model.
import { describe, expect, test } from 'bun:test'
import { suggestConnectors } from '../../src/server/connectors/suggest.js'

describe('suggestConnectors', () => {
  test('matches by the words of a request and says how to add each one', () => {
    const r = suggestConnectors('read and write files on my computer')
    expect(r.length).toBeGreaterThan(0)
    expect(r.length).toBeLessThanOrEqual(3)
    const fs = r.find((x) => x.name === 'Filesystem')
    expect(fs).toBeDefined()
    expect(fs.add).toMatchObject({ name: 'Filesystem', command: 'npx' })
    expect(fs.add.args.length).toBeGreaterThan(0)
    expect(fs.about.length).toBeGreaterThan(0)
  })
  test('a request that matches nothing, or says nothing, offers nothing', () => {
    expect(suggestConnectors('zzzz qqqq')).toEqual([])
    expect(suggestConnectors('')).toEqual([])
    expect(suggestConnectors('a to of')).toEqual([]) // words too short to mean anything
  })
  test('the best match comes first and the limit is kept', () => {
    const r = suggestConnectors('git repository commits history', 1)
    expect(r).toHaveLength(1)
    expect(r[0].name).toBe('Git')
  })
})
