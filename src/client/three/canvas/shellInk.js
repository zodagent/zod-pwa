// Colours for a command line the way an editor shows a shell: the command word, its flags, strings, operators and numbers each in their own hue
// (the hues are the theme's: blue is its information tone, purple its accent, green its "done", amber its warning). Pure (no drawing), so it can be tested; termBlock.js draws it.
export const SHELL_INK = {
  cmd: '#7aa7ff',
  flag: '#c084fc',
  str: '#6fd08a',
  op: '#e8b84a',
  num: '#e8b84a',
  plain: '#e3e1db',
}

/**
 * One line cut into coloured pieces. `quote` is the quote still open from the line before ('' when none); the state after the line is returned as `quote`.
 * @param {string} line
 * @param {string} [quote]
 * @returns {{ parts: { t: string, k: keyof typeof SHELL_INK }[], quote: string }}
 */
export function shellTokens(line, quote = '') {
  const parts = []
  let i = 0,
    atCmd = !quote && /^\s*$/.test(line.slice(0, 0))
  const push = (t, k) => t && parts.push({ t, k })
  while (i < line.length) {
    const c = line[i]
    if (quote) {
      let j = i
      while (j < line.length && line[j] !== quote) j += line[j] === '\\' ? 2 : 1
      if (j < line.length) {
        push(line.slice(i, j + 1), 'str')
        quote = ''
        i = j + 1
      } else {
        push(line.slice(i), 'str')
        i = line.length
      }
    } else if (c === '"' || c === "'" || c === '`') {
      quote = c
      let j = i + 1
      while (j < line.length && line[j] !== c) j += line[j] === '\\' ? 2 : 1
      if (j < line.length) {
        push(line.slice(i, j + 1), 'str')
        quote = ''
        i = j + 1
      } else {
        push(line.slice(i), 'str')
        i = line.length
      }
      atCmd = false
    } else if (/\s/.test(c)) {
      let j = i
      while (j < line.length && /\s/.test(line[j])) j++
      push(line.slice(i, j), 'plain')
      i = j
    } else if (/[|&;<>]/.test(c)) {
      let j = i
      while (j < line.length && /[|&;<>]/.test(line[j])) j++
      push(line.slice(i, j), 'op')
      i = j
      atCmd = true
    } else {
      let j = i
      while (j < line.length && !/[\s|&;<>"'`]/.test(line[j])) j++
      const w = line.slice(i, j)
      push(w, atCmd ? 'cmd' : /^--?[A-Za-z]/.test(w) ? 'flag' : /^[0-9][0-9.:]*$/.test(w) ? 'num' : 'plain')
      atCmd = false
      i = j
    }
  }
  return { parts, quote }
}
