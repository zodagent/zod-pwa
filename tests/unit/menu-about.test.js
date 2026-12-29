import { expect, test } from 'bun:test'
import { aboutChat, aboutFolder, menuIntro } from '../../src/client/three/canvas/menuAbout.js'

test('a menu says which chat and which folder it is for', () => {
  const a = aboutChat('System specs and running processes', { name: 'Downloads', path: '/home/rana/Downloads' })
  expect(menuIntro(a)).toContain('the chat “System specs and running processes”')
  expect(menuIntro(a)).toContain('in the folder “Downloads” (/home/rana/Downloads)')
  expect(a.short).toBe('“System specs and running pr…”')
  expect(aboutChat('hello', null).where).toBe('in no folder')
  expect(aboutChat('hello', { name: '', path: '/home/rana/Documents' }).where).toBe('working in /home/rana/Documents')
  expect(aboutChat('', null).name).toBe('the chat “New chat”')
  const f = aboutFolder('zod-pwa', '/home/rana/Documents/zod-pwa')
  expect(menuIntro(f)).toContain('the folder “zod-pwa”**, at /home/rana/Documents/zod-pwa')
  expect(menuIntro(null)).toContain('what you can do here')
})
