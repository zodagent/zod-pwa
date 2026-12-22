// The window's geometry, pure: which handle a point is on and where the frame goes for a drag (tested without a window).
// a phone's size, the same floor main.js clamps to (MIN_WIDTH, MIN_HEIGHT there)
const MIN_WINDOW_WIDTH = 360
const MIN_WINDOW_HEIGHT = 480
const EDGE = 6 // px of resize grip along a side
const CORNER = 14 // px of resize grip at a corner
export const BAR = 38 // the height of the top bar, where the window can be grabbed

/** Where a window's frame goes for a pointer travel (dx, dy) on one of its handles (n s e w ne nw se sw). Pure. */
export function resizeFrame(edge, base, dx, dy) {
  let width = base.width
  let height = base.height
  if (edge.includes('e')) width = base.width + dx
  if (edge.includes('w')) width = base.width - dx
  if (edge.includes('s')) height = base.height + dy
  if (edge.includes('n')) height = base.height - dy
  width = Math.max(MIN_WINDOW_WIDTH, Math.round(width))
  height = Math.max(MIN_WINDOW_HEIGHT, Math.round(height))
  let x = base.x
  let y = base.y
  if (edge.includes('w')) x = Math.round(base.x + (base.width - width))
  if (edge.includes('n')) y = Math.round(base.y + (base.height - height))
  return { x, y, width, height }
}

/** Which handle a point is on: 'n' 's' 'e' 'w', a corner, or '' (none). */
export function edgeAt(x, y, w, h) {
  const nearX = (d) => x < d || x > w - d
  const nearY = (d) => y < d || y > h - d
  let v = ''
  let hz = ''
  if (y < (nearX(CORNER) ? CORNER : EDGE)) v = 'n'
  else if (y > h - (nearX(CORNER) ? CORNER : EDGE)) v = 's'
  if (x < (nearY(CORNER) ? CORNER : EDGE)) hz = 'w'
  else if (x > w - (nearY(CORNER) ? CORNER : EDGE)) hz = 'e'
  return v + hz
}

export const CURSOR = {
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
}
