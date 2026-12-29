// The two sections the Computer and Chrome card shows under its status lines: the clients connected to the daemon (Claude Code and the like) and the
// calls they made lately. Plain rows in the card's own look; every text is measured and cut with an ellipsis, so none runs past the card's edge.

import { copyText } from './chatActions.js'
import { hintLine } from './chatMin.js'
import { clipTo } from './daemonActivity.js'
import { disc, mw, text } from './drawPrimitives.js'

const GREEN = '#4ec27a'
const RED = '#e5534b'
const DIM = '#6f6d68'
const ROW = 24
const ADD = 'claude mcp add --scope user zod-browser -- zod-daemon mcp'

/** A small head over a section. Returns the height. */
function head(x, y, label) {
  text(label, x, y + 8, { size: 10.5, weight: 700, color: '#7d7b75', nb: 1 })
  return 24
}

/** One quiet line of words. Returns the height. */
function line(x, y, w, label, color = DIM) {
  text(
    clipTo(label, w, (s) => mw(s, 12.5)),
    x + 2,
    y + 9,
    { size: 12.5, color, nb: 1 },
  )
  return ROW
}

/** The connected clients: a dot (green while one is calling), its name and version, and beside or under it how many calls and when it was last seen. */
function clientRows(x, y, w, v) {
  let yy = y + head(x, y, 'CONNECTED CLIENTS')
  if (!v.clients.length) {
    yy += line(x, yy, w, 'No MCP client has connected yet. In Claude Code, add this:')
    const copy = () => copyText(ADD)
    const add = [
      { label: ADD, fn: copy },
      { label: 'Copy', on: true, fn: copy },
    ]
    return yy - y + hintLine(x, yy, w, add, 'dmca')
  }
  for (const c of v.clients) {
    const who = c.version ? `${c.name} ${c.version}` : c.name
    const metaW = mw(c.text, 12)
    // the meta goes beside the name when the name keeps room, else under it
    const beside = w - 20 - metaW - 12 >= Math.min(mw(who, 13), 140)
    disc(x + 8, yy + 9, 3.5, c.active ? GREEN : '#55534e')
    const nameW = beside ? w - 20 - metaW - 12 : w - 20
    text(
      clipTo(who, nameW, (s) => mw(s, 13)),
      x + 20,
      yy + 9,
      { size: 13, color: '#d3d1cb', nb: 1 },
    )
    if (beside) text(c.text, x + w, yy + 9, { size: 12, color: c.active ? GREEN : DIM, align: 'r', nb: 1 })
    yy += ROW
    if (!beside) {
      text(
        clipTo(c.text, w - 20, (s) => mw(s, 12)),
        x + 20,
        yy + 5,
        { size: 12, color: c.active ? GREEN : DIM, nb: 1 },
      )
      yy += ROW - 4
    }
  }
  return yy - y + 6
}

/** The last calls, newest first: ok or failed mark, the time, the tool, and at the right who called and how long it took. A failure is red, with its error under it. */
function callRows(x, y, w, v) {
  let yy = y + head(x, y, 'RECENT ACTIVITY')
  if (!v.calls.length) return yy - y + line(x, yy, w, 'No calls yet.') + 6
  const tw = mw('00:00:00', 12) + 8
  for (const c of v.calls) {
    const room = w - 20 - tw
    const meta = clipTo([c.client, c.took].filter(Boolean).join(' · '), Math.floor(room * 0.45), (s) => mw(s, 12))
    const metaW = meta ? mw(meta, 12) + 12 : 0
    text(c.ok ? '✓' : '✕', x + 2, yy + 9, { size: 13, color: c.ok ? GREEN : RED, nb: 1 })
    text(c.time, x + 20, yy + 9, { size: 12, color: DIM, nb: 1 })
    text(
      clipTo(c.tool, room - metaW, (s) => mw(s, 13)),
      x + 20 + tw,
      yy + 9,
      { size: 13, color: c.ok ? '#d3d1cb' : RED, nb: 1 },
    )
    if (meta) text(meta, x + w, yy + 9, { size: 12, color: c.ok ? DIM : RED, align: 'r', nb: 1 })
    yy += ROW
    if (!c.ok && c.error) {
      text(
        clipTo(c.error, room, (s) => mw(s, 11.5)),
        x + 20 + tw,
        yy + 3,
        { size: 11.5, color: '#b5544d', nb: 1 },
      )
      yy += ROW - 6
    }
  }
  return yy - y + 6
}

/** Both sections for a feed view (daemonActivity.js feedView). Returns the height; a daemon without a feed, or one not answered yet, gets one quiet line. */
export function activityBlock(x, y, w, v) {
  if (v.status === 'absent')
    return line(x, y, w, 'No activity feed in this daemon version. Update the daemon to see who uses it.') + 6
  if (v.status === 'loading') return line(x, y, w, v.error || 'Reading what the daemon is doing…') + 6
  const h = clientRows(x, y, w, v)
  return h + callRows(x, y + h, w, v) + (v.error ? line(x, y + h, w, v.error) : 0)
}
