import { expect, test } from 'bun:test'
import { pickOutcome } from '../../src/client/three/canvas/folderPick.js'

const here = { paired: true, remote: '' }

test('a folder chosen in the window is used, and a closed window changes nothing', () => {
  expect(pickOutcome(here, { ok: true, path: '/home/me/Work' })).toEqual({ path: '/home/me/Work' })
  expect(pickOutcome(here, { ok: false, cancelled: true })).toEqual({})
})

test('when the window cannot open, it says why and how to type the folder', () => {
  expect(pickOutcome({ paired: false }, null).error).toContain('needs the Zod daemon')
  expect(pickOutcome({ paired: true, remote: 'https://box' }, null).error).toContain('another computer')
  const old = "this route is not in the daemon's hub yet: /api/workspace/pick"
  expect(pickOutcome(here, { ok: false, error: old }).error).toContain('Update your Zod daemon')
  const none = pickOutcome(here, { ok: false, error: 'no desktop session' }).error
  expect(none).toBe('No folder window opened, so type it instead: /folder ~/Documents (no desktop session)')
})
