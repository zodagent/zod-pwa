import { expect, test } from 'bun:test'
import { newer, nextVersion, sectionOf, withSection } from '../../buildScripts/lib/release-plan.js'

test('the next version', () => {
  expect(nextVersion('4.3.9')).toBe('4.3.10')
  expect(nextVersion('4.3.9', 'minor')).toBe('4.4.0')
  expect(nextVersion('4.3.9', 'major')).toBe('5.0.0')
  expect(nextVersion('4.3.9', '4.5.0')).toBe('4.5.0')
  expect(() => nextVersion('4.3.9', '4.3.9')).toThrow('not later')
  expect(() => nextVersion('4.3.9', 'big')).toThrow('not a version')
  expect(newer('4.10.0', '4.9.9')).toBe(true)
  expect(newer('4.2.3', '4.3.0')).toBe(false)
})

test('the changelog gets a section, and one written by hand is kept', () => {
  const log = '# Changelog\n\n## [1.0.0] — 2026-01-01\n\n- First.\n'
  const made = withSection(log, '1.0.1', '2026-01-02', ['Fix $& it'])
  expect(made).toBe('# Changelog\n\n## [1.0.1] — 2026-01-02\n\n- Fix $& it\n\n## [1.0.0] — 2026-01-01\n\n- First.\n')
  expect(withSection(made, '1.0.1', '2026-01-03', ['other'])).toBe(made)
  expect(sectionOf(made, '1.0.1')).toBe('- Fix $& it')
  const by = withSection(log.replace('## [1.0.0]', '## [Unreleased]\n\n- Mine.\n\n## [1.0.0]'), '1.1.0', '2026-01-02', [
    'x',
  ])
  expect(by).toContain('## [1.1.0] — 2026-01-02\n\n- Mine.')
  expect(by).not.toContain('- x')
})
