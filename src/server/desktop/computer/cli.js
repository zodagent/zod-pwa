// computer: look at the screen and press keys and buttons. `bun cli.js <doctor|screenshot|click|move|type|key|scroll|setup|undo> ...`; one JSON line out.
//   doctor                          which desktop this is and which tools are installed
//   screenshot [path]               a PNG of the screen (default: a private file in the temp folder)
//   click x y [--right|--middle|--double]   move [x y]   type <text>   key <ctrl+c>   scroll <dx> <dy>
//   setup                           list what the Linux setup would change (nothing is changed)
//   setup --apply id,id             do those items only (each asks for your password through the system's own prompt)
//   undo                            reverse the setup this computer recorded
import { doctor, perform, setupItems, spawn } from './run.js'
import { applySetup, undoSetup } from './setup.js'

const say = (v) => process.stdout.write(`${JSON.stringify(v)}\n`)
const argsOf = (cmd, args, flags) => {
  if (cmd === 'screenshot') return { path: args[0] || `${process.env.TMPDIR || '/tmp'}/zod-screen-${Date.now()}.png` }
  if (cmd === 'click' || cmd === 'move')
    return {
      x: args[0],
      y: args[1],
      double: flags.has('--double'),
      button: flags.has('--right') ? 'right' : flags.has('--middle') ? 'middle' : 'left',
    }
  if (cmd === 'type') return { text: args.join(' ') }
  if (cmd === 'key') return { key: args[0] }
  return { dx: args[0], dy: args[1] }
}

export async function main(argv) {
  const [cmd, ...rest] = argv
  const flags = new Set(rest.filter((a) => a.startsWith('--')))
  const args = rest.filter((a) => !a.startsWith('--'))
  if (cmd === 'doctor') return say({ ok: true, ...doctor() })
  if (cmd === 'setup') {
    const items = setupItems()
    const at = rest.indexOf('--apply')
    if (at < 0) return say({ ok: true, items: items.map(({ id, what, root }) => ({ id, what, root })) })
    const chosen = String(rest[at + 1] || '')
      .split(',')
      .filter(Boolean)
    return say({ ok: true, ...(await applySetup(items, chosen, spawn)) })
  }
  if (cmd === 'undo') return say({ ok: true, ...(await undoSetup(spawn)) })
  const r = await perform(cmd, argsOf(cmd, args, flags))
  return say(r.png ? { ok: true } : r)
}

if (import.meta.main) await main(process.argv.slice(2))
