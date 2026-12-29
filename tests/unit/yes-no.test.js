import { expect, test } from 'bun:test'
import { yesNo } from '../../src/shared/yes-no.js'

test('a short typed reply answers an approval; a request does not', () => {
  for (const t of ['yes', 'Yes.', 'ok', 'go ahead', 'do it', 'Allow', 'haan']) expect(yesNo(t)).toBe(true)
  for (const t of ['no', 'No!', 'deny', "don't", 'cancel', 'nahi']) expect(yesNo(t)).toBe(false)
  for (const t of ['open the downloads folder', 'yes and also list it', 'notifications', '', null])
    expect(yesNo(t)).toBe(null)
})
