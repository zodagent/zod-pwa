// The daemon setup as a list of steps (pure: no drawing, no network, so it can be tested). The card in chatDaemon.js draws it.

const RELEASES = 'https://github.com/zodagent/zod-daemon/releases/latest/download'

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
      cmd: 'claude mcp add --scope user zod-browser -- zod-daemon mcp',
    },
  ]
  const first = steps.findIndex((s) => !s.done && !s.optional)
  return steps.map((s, i) => ({ ...s, current: i === first }))
}
