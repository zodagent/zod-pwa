// The setup screen's input lines, dressed like the sidebar's search: a small icon at the left (grey, the primary colour while it has the keys), the words on a
// thin line that turns primary on focus. The icon is a background picture of the input itself, so the input stays the one element its callers know.
import { ICONS } from './icons.js'

const KIND = { password: 'lock', key: 'lock', address: 'link', search: 'search' }

const picture = (paths, colour) =>
  `url("data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='${colour}' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'>${paths
      .split('|')
      .map((d) => `<path d='${d}'/>`)
      .join('')}</svg>`,
  )}")`

/** Give an input its icon (`kind`: password, key, address or search) and return it. A password or a key also gets an eye at its right end. */
export function dress(win, input, kind) {
  const paths = ICONS[KIND[kind] || 'search']
  input.classList.add('zf')
  const secret = kind === 'password' || kind === 'key' // starts hidden, as dots; the eye shows the characters or hides them again
  const paint = (on) => {
    const accent = on ? win.getComputedStyle(input).getPropertyValue('--za').trim() : ''
    const pics = [picture(paths, accent || '#8c8a84')]
    if (secret) pics.push(picture(input.type === 'password' ? ICONS.eye : ICONS.eyeOff, '#8c8a84'))
    input.style.backgroundImage = pics.join(',')
    input.style.backgroundPosition = secret ? '4px 50%, right 4px center' : '4px 50%'
    input.style.backgroundSize = secret ? '15px 15px, 16px 16px' : '15px 15px'
    if (secret) input.style.paddingRight = '30px'
  }
  paint(false)
  input.addEventListener('focus', () => paint(true))
  input.addEventListener('blur', () => paint(false))
  if (secret)
    input.addEventListener('click', (e) => {
      if (e.offsetX < input.clientWidth - 30) return // only the eye at the right end
      input.type = input.type === 'password' ? 'text' : 'password'
      paint(true)
    })
  return input
}
