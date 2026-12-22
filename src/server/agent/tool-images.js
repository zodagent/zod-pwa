// ── A picture a tool returned (a screenshot of the screen or of a page), kept so the chat can show it ──────────────────────────────────
// The model sees the picture in the tool's result; the person sees it in the chat: a small preview in the tool's row, the whole picture when the row
// is opened, full size when it is pressed. The picture is saved as a file the agent made (agent/files.js, served at /api/attachments/<id>), shrunk
// to a width a screen shows (a 4K screenshot is several MB), and the chat keeps only its address.
import { saveFile } from './files.js'

const MAX_WIDTH = 1280

/** The first picture in a tool result's content (`[{ type: 'image', data, mimeType }]`), as bytes and a type; null when there is none. */
export function imageIn(content) {
  for (const part of Array.isArray(content) ? content : []) {
    if (part?.type !== 'image' || typeof part.data !== 'string' || part.data.length < 64) continue
    return { bytes: Buffer.from(part.data, 'base64'), type: String(part.mimeType || 'image/png') }
  }
  return null
}

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }

/**
 * Keep the first picture of a tool result. Returns `{ url, name }` for the chat, or null (no picture, or it could not be saved: the tool's own
 * result is unaffected).
 * @param {any} content the tool result's content parts
 * @param {string} label what the tool is called, for the file's name
 */
export async function keepToolImage(content, label = 'picture') {
  try {
    const img = imageIn(content)
    if (!img) return null
    let { bytes, type } = img
    try {
      const sharp = (await import('sharp')).default
      bytes = await sharp(bytes, { failOn: 'none' })
        .rotate()
        .resize(MAX_WIDTH, MAX_WIDTH, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 78 })
        .toBuffer()
      type = 'image/jpeg'
    } catch {
      /* no resizer here: the picture is kept as it came */
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const name = `${
      String(label)
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/^-+|-+$/g, '')
        .toLowerCase() || 'picture'
    }-${stamp}.${EXT[type] || 'png'}`
    const f = saveFile(name, bytes, { type, by: 'agent' })
    return { url: f.url, name: f.name }
  } catch {
    return null
  }
}
