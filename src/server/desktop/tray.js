// ── The system tray (Windows notification area, macOS menu bar, Linux indicator) ────────────────────────────────────────────────
// One icon with a small menu: show or hide the window, look for an update, uninstall, quit. While the icon is there the window's close button hides
// the window instead of ending the app, so routines and schedules keep running; "Quit" ends it. Where the system has no tray (some Linux
// desktops without an indicator) the icon is not created and closing the window quits as before, so the app can never be left running
// with no way to reach it.
import { spawn } from 'node:child_process'
import { Tray, Utils } from 'electrobun/bun'
import { createLogger } from '../core/logger.js'

const log = createLogger('Tray')
const TRAY_IMAGE = {
  darwin: 'views://tray/iconTemplate.png',
  win32: 'views://tray/icon.ico',
  linux: 'views://tray/icon.png',
}

/**
 * @param {object} o
 * @param {{ show: () => void, hide: () => void, focus: () => void, unminimize: () => void }} o.window
 * @param {string} o.version
 * @param {() => Promise<unknown>} o.checkForUpdates
 * @param {(() => void) | null} [o.uninstall] runs the uninstaller (null: none to offer, e.g. a portable install)
 * @param {() => void} o.quit
 */
// Windows 11 puts a new tray icon in the "hidden icons" overflow until the person drags it out, which reads as "there is no tray icon".
// The system keeps one settings entry per program under NotifyIconSettings; marking ours as promoted shows it on the taskbar.
function promoteOnWindows() {
  if (process.platform !== 'win32') return
  // Windows stores a program under a known folder as "{folder GUID}\dev.zodagent.app\stable\app\bin\bun.exe", so match the part from the
  // app's own folder name on (and the whole path when it is somewhere else)
  const exe = process.execPath
  const at = exe.indexOf('dev.zodagent.app')
  const tail = (at >= 0 ? exe.slice(at) : exe).replace(/'/g, "''")
  const script =
    String.raw`$t='${tail}'; Get-ChildItem 'HKCU:\Control Panel\NotifyIconSettings' -ErrorAction SilentlyContinue | ` +
    `Where-Object { $x = (Get-ItemProperty $_.PSPath).ExecutablePath; $x -and $x.EndsWith($t, [StringComparison]::OrdinalIgnoreCase) } | ` +
    `ForEach-Object { Set-ItemProperty -Path $_.PSPath -Name IsPromoted -Value 1 -Type DWord }`
  try {
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script], {
      stdio: 'ignore',
      windowsHide: true,
    })
    p.on('error', () => {})
    p.unref()
  } catch {
    /* the icon is then in the overflow menu: still reachable */
  }
}

export function startTray({
  window,
  version,
  checkForUpdates,
  openInBrowser = () => {},
  uninstall = null,
  quit = () => Utils.quit(),
}) {
  let visible = true
  let tray = null
  try {
    tray = new Tray({
      title: '',
      // the same cube as the app icon; a template image on macOS so the menu bar tints it for light and dark
      // macOS: a template PNG; Windows: an .ico (the native tray loads it with LoadImage, which does not read PNG: a PNG there is a blank
      // icon); Linux: a PNG
      image: TRAY_IMAGE[process.platform] || TRAY_IMAGE.linux,
      template: process.platform === 'darwin',
      width: 18,
      height: 18,
    })
  } catch (e) {
    log.warn('no system tray here', { error: String(e?.message || e) })
    return { ok: false, hideInstead: () => false }
  }
  if (!tray?.ptr) return { ok: false, hideInstead: () => false }

  const show = () => {
    try {
      window.show()
      window.unminimize()
      window.focus()
      visible = true
    } catch (e) {
      log.warn('could not show the window', { error: String(e?.message || e) })
    }
    menu()
  }
  const hide = () => {
    try {
      window.hide()
      visible = false
    } catch (e) {
      log.warn('could not hide the window', { error: String(e?.message || e) })
    }
    menu()
  }
  function menu() {
    tray.setMenu([
      { label: `Zod Agent ${version}`, enabled: false },
      { type: 'divider' },
      { label: visible ? 'Hide window' : 'Show window', action: visible ? 'hide' : 'show' },
      { label: 'Open in browser', action: 'browser' },
      { label: 'Check for updates', action: 'update' },
      { type: 'divider' },
      ...(uninstall ? [{ label: 'Uninstall Zod Agent…', action: 'uninstall' }] : []),
      { label: 'Quit Zod Agent', action: 'quit' },
    ])
  }
  menu()

  tray.on('tray-clicked', (event) => {
    const action = event?.data?.action
    if (action === 'show') show()
    else if (action === 'hide') hide()
    else if (action === 'browser') openInBrowser()
    else if (action === 'update') void Promise.resolve(checkForUpdates()).catch(() => {})
    else if (action === 'uninstall') uninstall?.()
    else if (action === 'quit') quit()
    else if (!action) visible ? hide() : show() // a click on the icon itself
  })
  setTimeout(promoteOnWindows, 1500)
  log.info('system tray ready')
  return {
    ok: true,
    // the window's close button: hide to the tray instead of quitting
    hideInstead: () => {
      hide()
      return true
    },
    show,
  }
}
