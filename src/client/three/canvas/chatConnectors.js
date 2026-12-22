// Connectors in the chat: the apps I can use, as one stripe (each as wide as the tools it gives) and a line for each.

import { plain } from './chatAsk.js'
import { hintLine, listLines } from './chatMin.js'
import { note, start } from './chatSay.js'
import { installHint } from './daemonNeeded.js'
import { rect, text } from './drawPrimitives.js'
import { hit } from './hitRegions.js'
import { CX } from './mainLayout.js'
import { MONO } from './renderCore.js'
import { G } from './shared.js'

const CN_COLOURS = ['#3d7de0', '#f97316', '#14b8a6', '#f59e0b', '#a855f7', '#ec4899', '#84cc16', '#06b6d4']
function connectors(_b, X, c, width) {
  return plain(X, c, width, (x, y, w) => {
    const list = CX.servers || [],
      on = list.filter((s) => s.status === 'connected'),
      tools = on.reduce((n, s) => n + (s.tools || []).length, 0)
    text(list.length ? `${on.length} on, ${tools} tools I can use` : 'No connectors yet', x + 4, y + 18, {
      size: 22,
      weight: 500,
      fam: MONO,
      color: '#f1efe9',
      nb: 1,
    })
    rect(x, y + 36, w, 2, on.length ? '#3fb97a' : '#55534e', { opacity: 0.9 })
    let yy = y + 50
    // one stripe per connector, as wide as the tools it gives
    if (tools) {
      let sx = x
      on.forEach((s, i) => {
        const n = (s.tools || []).length,
          bw = i === on.length - 1 ? x + w - sx : Math.max(3, Math.round((n / tools) * w))
        if (n) {
          rect(sx, yy, bw, 28, CN_COLOURS[i % CN_COLOURS.length])
          hit(sx, yy, bw, 28, `cns${i}`, () => note('info', `${s.name || s.id} gives me ${n} tools.`))
        }
        sx += bw
      })
      yy += 40
    }
    yy += hintLine(
      x,
      yy,
      w,
      [
        ...installHint('Connectors'),
        {
          label: 'Add a connector',
          on: true,
          fn: () =>
            start(
              'Install a connector for ',
              'Say which app, in the message box, and send it: I will connect it and tell you what it can do.',
            ),
        },
      ],
      'cna',
    )
    if (list.length) {
      yy += 4
      yy += listLines(
        x,
        yy,
        w,
        'CONNECTORS',
        list.slice(0, 12).map((s) => {
          const up = s.status === 'connected'
          return {
            mark: '●',
            markColor: up ? CN_COLOURS[on.indexOf(s) % CN_COLOURS.length] : '#55534e',
            text: s.name || s.id,
            dim: !up,
            sub: `${up ? '' : `${s.status || 'not connected'} · `}${(s.tools || []).length} tools`,
            action: {
              label: up ? 'What can it do?' : 'Fix it',
              fn: () =>
                start(
                  up
                    ? `What can the ${s.name || s.id} connector do? `
                    : `The ${s.name || s.id} connector is not connected. Please fix it. `,
                  'Send it and I will look into it.',
                ),
            },
          }
        }),
        'cn',
      )
      yy += hintLine(
        x,
        yy,
        w,
        list.slice(0, 12).map((s) => ({
          label: `Remove ${s.name || s.id}`,
          color: '#a8554f',
          fn: () =>
            start(
              `Remove the ${s.name || s.id} connector. `,
              'Send it and I will remove it, then tell you it is done.',
            ),
        })),
        'cnr',
      )
    }
    return yy - y
  })
}

Object.assign(G.viewBlocks, { 'zod-connectors': connectors })
