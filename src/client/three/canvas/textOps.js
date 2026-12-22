// Pure text-editing helpers for the canvas text fields (no drawing, no state): word and line stops, and "which character is at this x".

/** The start of the word left of `pos` (spaces first, then the word). */
export function prevWord(s, pos) {
  let i = Math.min(pos, s.length)
  while (i > 0 && /\s/.test(s[i - 1])) i--
  while (i > 0 && !/\s/.test(s[i - 1])) i--
  return i
}

/** The end of the word right of `pos`. */
export function nextWord(s, pos) {
  let i = Math.max(pos, 0)
  while (i < s.length && /\s/.test(s[i])) i++
  while (i < s.length && !/\s/.test(s[i])) i++
  return i
}

/** The word under `pos` as [a, b] (a run of spaces is its own "word"). */
export function wordAt(s, pos) {
  const i = Math.min(Math.max(pos, 0), s.length)
  const sp = (c) => /\s/.test(c)
  const ref = i < s.length ? s[i] : s[i - 1]
  if (ref === undefined) return [0, 0]
  let a = i,
    b = i
  const same = (c) => sp(c) === sp(ref)
  while (a > 0 && same(s[a - 1])) a--
  while (b < s.length && same(s[b])) b++
  return [a, b]
}

/** [start, end] of the line (split on newlines) that holds `pos`. */
export function lineBounds(s, pos) {
  const a = s.lastIndexOf('\n', pos - 1) + 1
  let b = s.indexOf('\n', pos)
  if (b < 0) b = s.length
  return [a, b]
}

/** `pos` moved one line up (dir -1) or down (dir 1), keeping the column; null when there is no such line. */
export function lineMove(s, pos, dir) {
  const [a, b] = lineBounds(s, pos)
  const col = pos - a
  if (dir < 0) {
    if (a === 0) return null
    const [pa, pb] = lineBounds(s, a - 1)
    return Math.min(pa + col, pb)
  }
  if (b >= s.length) return null
  const [na, nb] = lineBounds(s, b + 1)
  return Math.min(na + col, nb)
}

/** The index of the character boundary nearest to `x` in `str` drawn from x0, given a width function. */
export function indexAtX(str, x0, x, measure) {
  if (x <= x0) return 0
  let lo = 0,
    hi = str.length
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (x0 + measure(str.slice(0, mid)) <= x) lo = mid
    else hi = mid - 1
  }
  if (lo < str.length) {
    const a = measure(str.slice(0, lo)),
      b = measure(str.slice(0, lo + 1))
    if (x0 + (a + b) / 2 < x) return lo + 1
  }
  return lo
}

/** Wrap `s` to `maxW` (measure(str) -> width): lines with the index each starts at. Dropped spaces at a wrap belong to no line. */
export function wrapSpans(s, maxW, measure) {
  const out = []
  let base = 0
  ;(s || '').split('\n').forEach((par) => {
    if (!par) {
      out.push({ t: '', start: base })
      base += 1
      return
    }
    let cur = '',
      cs = base,
      ti = base
    par.split(/(\s+)/).forEach((tok) => {
      if (!tok) return
      if (!cur || measure(cur + tok) <= maxW) {
        if (!cur) cs = ti
        cur += tok
      } else {
        out.push({ t: cur, start: cs })
        const tr = tok.trimStart()
        cs = ti + (tok.length - tr.length)
        cur = tr
      }
      while (measure(cur) > maxW && cur.length > 1) {
        let k = cur.length - 1
        while (k > 1 && measure(cur.slice(0, k)) > maxW) k--
        out.push({ t: cur.slice(0, k), start: cs })
        cur = cur.slice(k)
        cs += k
      }
      ti += tok.length
    })
    out.push({ t: cur, start: cs })
    base += par.length + 1
  })
  return out
}

/** Which wrapped line holds `pos`, and the column in it. */
export function spanOf(spans, pos) {
  let li = 0
  for (let i = 0; i < spans.length; i++) if (spans[i].start <= pos) li = i
  const sp = spans[li] || { t: '', start: 0 }
  return { li, col: Math.min(Math.max(pos - sp.start, 0), sp.t.length) }
}
