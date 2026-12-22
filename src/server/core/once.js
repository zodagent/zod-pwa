// State made on first use: once(make) gives a function that returns it. Module-level variables that hold "the" agent, "the" connections or
// "the" running chats are one of these, so nothing is built until the first call.
export function once(make) {
  let made = false
  let value
  return () => {
    if (!made) {
      value = make()
      made = true
    }
    return value
  }
}
