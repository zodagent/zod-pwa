// The one door by which anything outside the hub (the agent, a routine) sets the computer's desktop picture: the hub owns the wallpaper library that
// knows where the pictures are kept, and binds this when it starts. Nothing is set before then.
let run = null
export const bindDesktopWallpaper = (fn) => {
  run = fn
}
/** Put one picture (an address the library knows, or a bundled one) on the desktop. */
export async function setDesktopPicture(url) {
  if (!run) throw new Error('the wallpaper library is not running in this process')
  return run(String(url || ''))
}
