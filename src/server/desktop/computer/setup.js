// ── Linux setup for computer control: every change listed first, each one chosen by the person, each one undone by undoSetup ────────────────
// Nothing is changed by looking at the plan. applySetup() does only the items whose id the person chose, writes down what it did in
// state/computer/setup.json, and undoSetup() reverses exactly that list. The three kinds of change:
//   packages   the input tools that are missing, from the distribution's package manager (one polkit prompt)
//   uinput     a udev rule so the logged-in person (not every user, not root) may use /dev/uinput, plus loading the module at boot
//   service    a systemd *user* service that runs ydotoold as the person; no root, no network, a socket only they can reach
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { statePath } from '../../core/data-root.js'
import { readJson, writeJson } from '../../core/files.js'

const RULE_FILE = '/etc/udev/rules.d/60-zod-uinput.rules'
const MODULE_FILE = '/etc/modules-load.d/zod-uinput.conf'
const RULE = 'KERNEL=="uinput", SUBSYSTEM=="misc", TAG+="uaccess", OPTIONS+="static_node=uinput"'
const SERVICE = `[Unit]
Description=Zod computer control: ydotoold (keyboard and mouse for this session)

[Service]
ExecStart=/usr/bin/env ydotoold --socket-path=%t/.ydotool_socket --socket-perm=0600
Restart=on-failure

[Install]
WantedBy=default.target
`
const PACKAGES = {
  apt: { add: ['apt-get', 'install', '-y'], remove: ['apt-get', 'remove', '-y'] },
  dnf: { add: ['dnf', 'install', '-y'], remove: ['dnf', 'remove', '-y'] },
  pacman: { add: ['pacman', '-S', '--noconfirm'], remove: ['pacman', '-R', '--noconfirm'] },
}
const record = () => statePath('computer', 'setup.json')
const sh = (script) => ['pkexec', 'sh', '-c', script]
const isGnome = (desktop) => /gnome|ubuntu|unity/i.test(desktop)

// the tools a desktop needs that its package manager can give: GNOME captures through its portal and types through ydotool; wlroots
// desktops use grim and wtype; X11 uses xdotool and maim
function wanted(session, desktop) {
  if (session === 'x11') return ['xdotool', 'maim']
  if (session !== 'wayland') return []
  return isGnome(desktop) ? ['ydotool'] : ['grim', 'ydotool', 'wtype']
}

/**
 * What would be changed, as a list the person ticks. Pure: nothing is touched.
 * @param {{ session: string, have: (n: string) => boolean, manager?: string, desktop?: string, home?: string, exists?: (p: string) => boolean }} o
 */
export function setupPlan({ session, have, manager = '', desktop = '', home = homedir(), exists = existsSync }) {
  const items = []
  const pm = PACKAGES[manager]
  const missing = pm ? wanted(session, desktop).filter((n) => !have(n)) : []
  if (missing.length)
    items.push({
      id: 'packages',
      what: `Install ${missing.join(', ')} (${manager}). Asks for your password once.`,
      root: true,
      run: sh([...pm.add, ...missing].join(' ')),
      undo: sh([...pm.remove, ...missing].join(' ')),
    })
  if (session !== 'wayland') return items
  if (!exists(RULE_FILE))
    items.push({
      id: 'uinput',
      what: `Let you (and only the person logged in at this computer) use the virtual keyboard and mouse: writes ${RULE_FILE} and ${MODULE_FILE}.`,
      root: true,
      run: sh(
        `printf '%s\\n' '${RULE}' > ${RULE_FILE} && printf 'uinput\\n' > ${MODULE_FILE} && modprobe uinput && udevadm control --reload && udevadm trigger --subsystem-match=misc`,
      ),
      undo: sh(`rm -f ${RULE_FILE} ${MODULE_FILE} && udevadm control --reload`),
    })
  const unit = join(home, '.config', 'systemd', 'user', 'zod-ydotoold.service')
  if (!exists(unit))
    items.push({
      id: 'service',
      what: `Start ydotoold as you, in your session only: writes ${unit} (no root; stop it any time with systemctl --user).`,
      root: false,
      unit,
      content: SERVICE,
      run: ['systemctl', '--user', 'enable', '--now', 'zod-ydotoold.service'],
      undo: ['systemctl', '--user', 'disable', '--now', 'zod-ydotoold.service'],
    })
  return items
}

async function applyOne(item, spawn) {
  if (item.unit) {
    mkdirSync(dirname(item.unit), { recursive: true })
    writeFileSync(item.unit, item.content, { mode: 0o644 })
    await spawn(['systemctl', '--user', 'daemon-reload'])
  }
  const r = await spawn(item.run)
  if (r.code !== 0 && item.unit) rmSync(item.unit, { force: true })
  return r
}

/** Does only the chosen items. `spawn(cmd) -> { code, err }`. Returns what was done and what failed. */
export async function applySetup(items, chosen, spawn) {
  const done = []
  const failed = []
  for (const item of items) {
    if (!chosen.includes(item.id)) continue
    const r = await applyOne(item, spawn)
    if (r.code === 0) done.push(item.id)
    else failed.push({ id: item.id, error: String(r.err || `exit ${r.code}`).slice(0, 300) })
  }
  if (done.length) {
    const keep = new Map((readJson(record(), { items: [] }).items || []).map((i) => [i.id, i]))
    for (const item of items)
      if (done.includes(item.id)) keep.set(item.id, { id: item.id, undo: item.undo, unit: item.unit || null })
    writeJson(record(), { items: [...keep.values()], at: new Date().toISOString() })
  }
  return { done, failed }
}

/** Reverses what applySetup recorded (and only that), then forgets it. */
export async function undoSetup(spawn) {
  const had = readJson(record(), { items: [] })
  const undone = []
  const failed = []
  for (const item of [...(had.items || [])].reverse()) {
    const r = await spawn(item.undo)
    if (r.code !== 0 && item.id !== 'service') {
      failed.push({ id: item.id, error: String(r.err || `exit ${r.code}`).slice(0, 300) })
      continue
    }
    if (item.unit) rmSync(item.unit, { force: true })
    undone.push(item.id)
  }
  const left = (had.items || []).filter((i) => failed.some((f) => f.id === i.id))
  writeJson(record(), { items: left, at: new Date().toISOString() })
  return { undone, failed }
}
