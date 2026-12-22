// A string cut to n characters, with an ellipsis where it was cut.
export const clip = (s, n = 50) => {
  s = String(s || '')
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}
