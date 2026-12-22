import { expect, test } from 'bun:test'
import { desktopCommand } from '../../src/server/core/desktop-notify.js'

test('each system gets a command that raises the notification, with the words safely quoted', () => {
  const [lin, linArgs] = desktopCommand('linux', 'Zod needs your OK', 'touch x')
  expect(lin).toBe('notify-send')
  expect(linArgs).toContain('touch x')

  const [mac, macArgs] = desktopCommand('darwin', 'Zod', 'say "hi"')
  expect(mac).toBe('osascript')
  expect(macArgs[1]).toContain('display notification "say \\"hi\\""') // the quotes inside the words are escaped

  const [win, winArgs] = desktopCommand('win32', "Zod's", "it's 'quoted'")
  expect(win).toBe('powershell')
  const script = winArgs.at(-1)
  expect(script).toContain("ShowBalloonTip(8000, 'Zod''s', 'it''s ''quoted''', 'Info')") // a quote in the words cannot end the string
  expect(winArgs).toContain('-NoProfile')

  expect(desktopCommand('freebsd', 'x', 'y')).toBeNull()
  expect(desktopCommand('linux', 't', 'a\nb\n  c')[1].at(-1)).toBe('a b c') // one line
})
