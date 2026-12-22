// A routine's script is a BODY (statements, ending in `return`). A model that has just read that a routine FILE is one function writes the
// script that way too (`async (input) => { ... }`): defined, never called, it would do nothing and answer nothing. A script that is only a
// function is called with the routine's input instead, so the job runs.
const FUNCTION_FIRST = /^\s*(?:async\s+)?(?:function\b|\([^()]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/

export const callIfFunction = (code) => {
  const src = String(code)
  return FUNCTION_FIRST.test(src) ? `return (${src.trim().replace(/;+\s*$/, '')})(input)` : src
}
