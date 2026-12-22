// Where the window goes at start: the size it was last left at, kept on a screen that is there now (pure, tested without a window).
export const MIN_WIDTH = 360 // a phone's size, where the app is in its phone layout; the smallest the window can be
export const MIN_HEIGHT = 480

/** A saved frame kept inside the screen's work area: never smaller than the minimum or larger than the area, and moved in so
 * the window cannot start off screen (a monitor that was unplugged). Without an area the frame is only kept at least the minimum. */
export function clampToArea(frame, area) {
  const width = Math.max(MIN_WIDTH, Math.round(frame.width))
  const height = Math.max(MIN_HEIGHT, Math.round(frame.height))
  const x = Math.round(frame.x)
  const y = Math.round(frame.y)
  if (!area || !(area.width > 0) || !(area.height > 0)) return { x, y, width, height }
  const w = Math.min(width, area.width)
  const h = Math.min(height, area.height)
  return {
    x: Math.min(Math.max(x, area.x), area.x + area.width - w),
    y: Math.min(Math.max(y, area.y), area.y + area.height - h),
    width: w,
    height: h,
  }
}
