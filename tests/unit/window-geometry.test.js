import { expect, test } from 'bun:test'
import { edgeAt, resizeFrame } from '../../src/client/three/canvas/windowGeometry.js'

test('the handle under a point: sides, corners, and none inside', () => {
  expect(edgeAt(500, 3, 1000, 800)).toBe('n')
  expect(edgeAt(997, 400, 1000, 800)).toBe('e')
  expect(edgeAt(3, 796, 1000, 800)).toBe('sw')
  expect(edgeAt(500, 400, 1000, 800)).toBe('')
})

test('resizing from the west or north edge keeps the opposite edge still, and stops at a phone size', () => {
  const base = { x: 100, y: 100, width: 800, height: 600 }
  expect(resizeFrame('e', base, 50, 0)).toEqual({ x: 100, y: 100, width: 850, height: 600 })
  expect(resizeFrame('nw', base, 20, 30)).toEqual({ x: 120, y: 130, width: 780, height: 570 })
  const small = resizeFrame('w', base, 5000, 0)
  expect(small.width).toBe(360)
  expect(small.x + small.width).toBe(900)
})

test('a saved window is brought back onto the screen and kept within the minimum and the work area', async () => {
  const { clampToArea } = await import('../../src/server/desktop/window-bounds.js')
  const area = { x: 0, y: 28, width: 1920, height: 1052 }
  expect(clampToArea({ x: 100, y: 80, width: 1280, height: 860 }, area)).toEqual({
    x: 100,
    y: 80,
    width: 1280,
    height: 860,
  })
  // a monitor that was unplugged: the window was far to the right and below
  expect(clampToArea({ x: 4000, y: 3000, width: 1000, height: 700 }, area)).toEqual({
    x: 920,
    y: 380,
    width: 1000,
    height: 700,
  })
  expect(clampToArea({ x: -500, y: -500, width: 1000, height: 700 }, area)).toEqual({
    x: 0,
    y: 28,
    width: 1000,
    height: 700,
  })
  // bigger than the screen: shrunk to it; tiny: raised to a phone's size
  expect(clampToArea({ x: 0, y: 0, width: 5000, height: 5000 }, area)).toEqual({
    x: 0,
    y: 28,
    width: 1920,
    height: 1052,
  })
  expect(clampToArea({ x: 10, y: 40, width: 100, height: 100 }, area)).toEqual({
    x: 10,
    y: 40,
    width: 360,
    height: 480,
  })
  // no screen geometry known: only the minimum applies
  expect(clampToArea({ x: 4000, y: 3000, width: 100, height: 100 }, null)).toEqual({
    x: 4000,
    y: 3000,
    width: 360,
    height: 480,
  })
})
