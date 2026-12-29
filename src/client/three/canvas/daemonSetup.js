// The daemon setup as a list of steps (pure: no drawing, no network, so it can be tested). The card in chatDaemon.js draws it.

const RELEASES = 'https://github.com/zodagent/zod-daemon/releases/latest/download'

/**
 * What this page can tell about the machine and the browser it runs in, so the setup says the right thing for it:
 * { os: 'windows' | 'mac' | 'linux' | 'android' | 'ios' | 'other', osName, mobile, chromium, browser }.
 * `chromium` is whether the Zod browser extension can be loaded here (Chrome, Edge, Brave, Opera, Vivaldi, Arc...).
 */
export function detectEnv(
  nav = typeof navigator === 'undefined' ? /** @type {any} */ ({}) : /** @type {any} */ (navigator),
) {
  const ua = String(nav.userAgent || '')
  const plat = String(nav.userAgentData?.platform || nav.platform || '')
  let os = 'other'
  if (/android/i.test(ua)) os = 'android'
  else if (/iphone|ipad|ipod/i.test(ua)) os = 'ios'
  else if (/win/i.test(plat) && !/darwin/i.test(plat)) os = 'windows'
  else if (/mac/i.test(plat)) os = 'mac'
  else if (/linux|x11|cros/i.test(`${plat} ${ua}`)) os = 'linux'
  const mobile = os === 'android' || os === 'ios' || nav.userAgentData?.mobile === true
  const brands = (nav.userAgentData?.brands || []).map((b) => String(b.brand))
  let browser = 'other'
  if (/firefox\//i.test(ua)) browser = 'Firefox'
  else if (/edg\//i.test(ua)) browser = 'Edge'
  else if (/opr\//i.test(ua)) browser = 'Opera'
  else if (/chrome\/|crios\/|chromium/i.test(ua) || brands.includes('Chromium')) browser = 'Chrome'
  else if (/safari\//i.test(ua)) browser = 'Safari'
  const chromium =
    !mobile && (browser === 'Chrome' || browser === 'Edge' || browser === 'Opera' || brands.includes('Chromium'))
  const osName =
    { windows: 'Windows', mac: 'macOS', linux: 'Linux', android: 'Android', ios: 'iOS' }[os] || 'this computer'
  return { os, osName, mobile, chromium, browser }
}

/** The operating system as the daemon names it (Go's GOOS) in words. */
export const OS_WORDS = { windows: 'Windows', darwin: 'macOS', linux: 'Linux' }
export const ARCH_WORDS = { amd64: 'x86-64', arm64: 'ARM64' }

/** The one line that installs the daemon on this computer: PowerShell on Windows, a shell line elsewhere. */
export function installCommand(
  platform = typeof navigator === 'undefined'
    ? ''
    : `${/** @type {any} */ (navigator).userAgentData?.platform || navigator.platform || ''}`,
) {
  return /win/i.test(platform) && !/darwin/i.test(platform)
    ? `irm ${RELEASES}/install.ps1 | iex`
    : `curl -fsSL ${RELEASES}/install.sh | sh`
}

/**
 * The setup as a short list a person can follow top to bottom: each step says what it is, whether it is done, and (when it is not) the one thing to do.
 * The installer does all of it in one go (the app opens already paired, Chrome opens on its extensions page, Claude Code is registered); the steps are what to
 * check, or to do by hand, when one of those did not happen. [{ title, done, detail, cmd?, current }]
 */
export function setupSteps(j, command = installCommand()) {
  const up = !!j?.running
  const paired = up && !!j.paired
  const ext = paired && !!j.extension?.connected
  const steps = [
    {
      title: 'Install the daemon',
      done: up,
      detail: 'Paste this in a terminal. It installs, starts at login and opens this app already connected.',
      cmd: command,
    },
    {
      title: 'Connect this app',
      done: paired,
      detail: 'Automatic after the install. If this page was open first, run the line, or type a pairing code.',
      cmd: 'zod-daemon open',
    },
    {
      title: 'Add the Chrome extension',
      done: ext,
      detail:
        'The install opens chrome://extensions with the folder copied: turn on Developer mode, Load unpacked, paste. Once only; it updates itself after.',
      cmd: 'zod-daemon extension install',
    },
    {
      title: 'Use it from Claude Code, Cursor or any MCP client',
      done: false,
      optional: true,
      detail: 'The install registers it with Claude Code when it is there. Anywhere else, add this as a stdio server.',
      cmd: MCP_ADD,
    },
  ]
  const first = steps.findIndex((s) => !s.done && !s.optional)
  return steps.map((s, i) => ({ ...s, current: i === first }))
}

/** The line that registers the daemon with an MCP client that is not Claude Code (a stdio server named by its command). */
export const MCP_ADD = 'claude mcp add --scope user zod-browser -- zod-daemon mcp'
