// The real logos of the connectors that have one: small SVG files bundled in assets/logos (served as ./logos) (Simple Icons, CC0), drawn once into a texture.
// A connector without one keeps its lettered tile. Nothing here is fetched from the web.
import { dirty } from './appState.js'
import { G, V } from './shared.js'

const HAVE = new Set(
  'git sqlite playwright-chrome github sentry brave-search notion airtable stripe supabase postgres figma huggingface'.split(
    ' ',
  ),
)
const cache = new Map()

/** The logo texture of a connector id: { state: 'l' | 'ok' | 'err', tex } or null when there is no logo for it. */
export function logoOf(id) {
  if (!HAVE.has(id)) return null
  // one flat colour for every logo (light ink on dark, dark ink on light), so they sit together like the lettered tiles do
  const ink = V.THEME === 'dark' ? '#d6d4ce' : '#3a3936',
    key = `${id}|${ink}`
  let t = cache.get(key)
  if (t) return t
  t = { state: 'l', tex: null }
  cache.set(key, t)
  fetch(`./logos/${id}.svg`)
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
    .then(
      (svg) =>
        new Promise((ok, no) => {
          const img = new Image()
          img.onload = () => ok(img)
          img.onerror = no
          img.src = `data:image/svg+xml;utf8,${encodeURIComponent(svg.replace(/fill="#[0-9a-fA-F]{3,6}"/, `fill="${ink}"`).replace('<svg ', '<svg width="64" height="64" '))}`
        }),
    )
    .then((img) => {
      const c = document.createElement('canvas')
      c.width = c.height = 64
      c.getContext('2d').drawImage(img, 0, 0, 64, 64)
      t.tex = G.mkTex(c)
      t.w = t.h = 64
      t.state = 'ok'
      dirty()
    })
    .catch(() => {
      t.state = 'err'
    })
  return t
}
