// A notification on the desktop itself, so what Zod says is seen when its window is not in front. The person's own "Notifications" switch
// (settings.notify) turns it off; tests never raise one.
import { spawn } from 'node:child_process'
import { appSettings } from './settings.js'

const psq = (t) => `'${String(t).replace(/'/g, "''")}'` // a PowerShell single-quoted string

/** The program and arguments that raise a notification on `platform`, or null where there is no way to. */
export function desktopCommand(platform, title, body = '') {
  const text = String(body).replace(/\s+/g, ' ').slice(0, 240)
  if (platform === 'linux') return ['notify-send', ['-a', 'Zod', '-u', 'normal', title, text]]
  if (platform === 'darwin')
    return ['osascript', ['-e', `display notification ${JSON.stringify(text)} with title ${JSON.stringify(title)}`]]
  if (platform === 'win32')
    // a tray balloon from PowerShell (it ships with Windows)
    return [
      'powershell',
      [
        '-NoProfile',
        '-WindowStyle',
        'Hidden',
        '-Command',
        `Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $n = New-Object System.Windows.Forms.NotifyIcon; $n.Icon = [System.Drawing.SystemIcons]::Information; $n.Visible = $true; $n.ShowBalloonTip(8000, ${psq(title)}, ${psq(text)}, 'Info'); Start-Sleep -Seconds 9; $n.Dispose()`,
      ],
    ]
  return null
}

export function notifyDesktop(title, body = '') {
  try {
    if (process.env.ZOD_TEST_ROOT || process.env.ZOD_NO_DESKTOP_NOTIFY || appSettings().notify === false) return
    const cmd = desktopCommand(process.platform, title, body)
    if (cmd)
      spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true })
        .on('error', () => {})
        .unref()
  } catch {
    /* no desktop notifier here: the bell and the chat still say it */
  }
}
