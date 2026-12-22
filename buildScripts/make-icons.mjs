// Regenerates the Windows icon (icon.ico) and the macOS iconset from the one master icon, icon-256.png: the Linux app icon, so the app
// looks the same on all three systems. Run `bun run icons:make` after changing the master.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { ROOT } from './lib/paths.js'

const dir = join(ROOT, 'src', 'client', 'assets', 'branding')
const master = join(dir, 'icon-256.png')
const png = (size) =>
  sharp(master)
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 }, kernel: 'lanczos3' })
    .png()
    .toBuffer()

// macOS: icon_<n>x<n>.png and the @2x of each (iconutil's names)
const set = join(dir, 'icon.iconset')
mkdirSync(set, { recursive: true })
for (const n of [16, 32, 128, 256, 512]) {
  writeFileSync(join(set, `icon_${n}x${n}.png`), await png(n))
  writeFileSync(join(set, `icon_${n}x${n}@2x.png`), await png(n * 2))
}

// Windows: an .ico. Windows' own loaders (LoadImage, which Electrobun's window and tray use, and the shell for shortcuts) read the classic
// BMP frame (a DIB with an AND mask) at every size; a PNG frame is only understood at 256. A PNG-framed icon showed as a default icon
// or nothing at all, so every size below 256 is a BMP frame and only the 256 frame is a PNG.
const rgba = async (input, size) => {
  const { data } = await sharp(input)
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 }, kernel: 'lanczos3' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return data
}
async function bmpFrame(input, s) {
  const px = await rgba(input, s)
  const maskRow = Math.ceil(s / 32) * 4
  const head = Buffer.alloc(40)
  head.writeUInt32LE(40, 0)
  head.writeInt32LE(s, 4)
  head.writeInt32LE(s * 2, 8) // the image and its AND mask
  head.writeUInt16LE(1, 12)
  head.writeUInt16LE(32, 14)
  head.writeUInt32LE(s * s * 4 + maskRow * s, 20)
  const body = Buffer.alloc(s * s * 4)
  for (let y = 0; y < s; y++)
    for (let x = 0; x < s; x++) {
      const src = ((s - 1 - y) * s + x) * 4 // bottom-up
      const dst = (y * s + x) * 4
      body[dst] = px[src + 2] // B
      body[dst + 1] = px[src + 1] // G
      body[dst + 2] = px[src] // R
      body[dst + 3] = px[src + 3] // A
    }
  return Buffer.concat([head, body, Buffer.alloc(maskRow * s)])
}
async function writeIco(input, sizes, out) {
  const frames = await Promise.all(sizes.map((s) => (s >= 256 ? png(256) : bmpFrame(input, s))))
  const head = Buffer.alloc(6 + 16 * sizes.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(sizes.length, 4)
  let offset = head.length
  sizes.forEach((s, i) => {
    const o = 6 + i * 16
    head[o] = s >= 256 ? 0 : s
    head[o + 1] = s >= 256 ? 0 : s
    head.writeUInt16LE(1, o + 4)
    head.writeUInt16LE(32, o + 6)
    head.writeUInt32LE(frames[i].length, o + 8)
    head.writeUInt32LE(offset, o + 12)
    offset += frames[i].length
  })
  writeFileSync(out, Buffer.concat([head, ...frames]))
}
await writeIco(master, [16, 24, 32, 48, 64, 128, 256], join(dir, 'icon.ico'))
console.log('icons written from icon-256.png')

// The tray icons. Windows and Linux: the cube on a dark rounded badge, so it shows on a light or a dark taskbar. macOS: a black cube on
// transparent, a "template" image the menu bar tints for light and dark itself.
const badge = Buffer.from(
  "<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64'><rect width='64' height='64' rx='14' fill='#14233a'/></svg>",
)
const cube = await sharp(master)
  .resize(44, 44, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png()
  .toBuffer()
await sharp(badge)
  .composite([{ input: cube, left: 10, top: 10 }])
  .png()
  .toFile(join(dir, 'tray-color.png'))
await sharp(master)
  .resize(60, 60, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .extend({ top: 2, bottom: 2, left: 2, right: 2, background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .linear(0, 0) // every colour channel to black, keeping the transparency
  .png()
  .toFile(join(dir, 'tray-template.png'))
// the Windows tray: a .ico too (Electrobun's tray loads it with LoadImage, which does not read PNG)
await writeIco(join(dir, 'tray-color.png'), [16, 20, 24, 32, 48, 64], join(dir, 'tray.ico'))
console.log('tray icons written')

// The Chrome extension's toolbar icons: the same badge, at the sizes Chrome asks for.
for (const n of [16, 32, 48, 128])
  await sharp(join(dir, 'tray-color.png'))
    .resize(n, n, { kernel: 'lanczos3' })
    .png()
    .toFile(join(ROOT, 'extension', 'chrome', 'icons', `icon${n}.png`))
console.log('extension icons written')
