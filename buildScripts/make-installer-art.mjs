// Artwork for the installers, drawn from the one master icon (icon-256.png) so every system shows the same cube:
//   installer/windows/art/wizard-side.png   164x314 left panel of the Windows setup wizard (and its 2x)
//   installer/windows/art/wizard-small.png  55x55 top-right mark on the wizard's inner pages
//   installer/macos/dmg-background.png      660x400 background of the Mac disk image (an arrow from the app to Applications)
// Run `bun run installer:art` after changing the icon; the results are committed so a build needs no drawing.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { ROOT } from './lib/paths.js'

const icon = join(ROOT, 'src', 'client', 'assets', 'branding', 'icon-256.png')
const FONT = "font-family='Segoe UI, Helvetica, Arial, sans-serif'"
const logo = (size) =>
  sharp(icon)
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer()

async function side(w, h, out) {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 164 314'>
    <defs><linearGradient id='g' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#14233a'/><stop offset='1' stop-color='#0b1220'/></linearGradient></defs>
    <rect width='164' height='314' fill='url(#g)'/>
    <circle cx='150' cy='20' r='90' fill='#2563eb' opacity='0.12'/>
    <text x='82' y='196' text-anchor='middle' ${FONT} font-size='19' font-weight='600' fill='#f1f5f9'>Zod Agent</text>
    <text x='82' y='216' text-anchor='middle' ${FONT} font-size='10.5' fill='#94a3b8'>Your agent, on your computer</text>
  </svg>`
  const mark = await logo(Math.round(w * 0.46))
  await sharp(Buffer.from(svg))
    .composite([{ input: mark, left: Math.round(w * 0.27), top: Math.round(h * 0.2) }])
    .png()
    .toFile(out)
}

async function small(size, out) {
  const bg = { create: { width: size, height: size, channels: 4, background: '#0b1220' } }
  await sharp(bg)
    .composite([
      { input: await logo(Math.round(size * 0.72)), left: Math.round(size * 0.14), top: Math.round(size * 0.14) },
    ])
    .png()
    .toFile(out)
}

async function dmg(out) {
  const W = 660
  const H = 400
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${W}' height='${H}'>
    <defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#14233a'/><stop offset='1' stop-color='#0b1220'/></linearGradient></defs>
    <rect width='${W}' height='${H}' fill='url(#g)'/>
    <text x='${W / 2}' y='58' text-anchor='middle' ${FONT} font-size='22' font-weight='600' fill='#f1f5f9'>Install Zod Agent</text>
    <text x='${W / 2}' y='84' text-anchor='middle' ${FONT} font-size='13' fill='#94a3b8'>Drag the app onto Applications</text>
    <path d='M 262 196 L 392 196' stroke='#60a5fa' stroke-width='3' stroke-linecap='round' stroke-dasharray='2 9' fill='none'/>
    <path d='M 380 182 L 402 196 L 380 210' stroke='#60a5fa' stroke-width='3' stroke-linecap='round' stroke-linejoin='round' fill='none'/>
    <text x='${W / 2}' y='${H - 32}' text-anchor='middle' ${FONT} font-size='11.5' fill='#64748b'>First time? Right-click the app and choose Open if macOS asks.</text>
  </svg>`
  await sharp(Buffer.from(svg)).png().toFile(out)
}

const win = join(ROOT, 'installer', 'windows', 'art')
const mac = join(ROOT, 'installer', 'macos')
mkdirSync(win, { recursive: true })
mkdirSync(mac, { recursive: true })
await side(164, 314, join(win, 'wizard-side.png'))
await side(328, 628, join(win, 'wizard-side@2x.png'))
await small(55, join(win, 'wizard-small.png'))
await small(110, join(win, 'wizard-small@2x.png'))
await dmg(join(mac, 'dmg-background.png'))
console.log('installer art written')
