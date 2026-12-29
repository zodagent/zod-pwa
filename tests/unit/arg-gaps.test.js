import { expect, test } from 'bun:test'
import { ARG_RULE, unsaid } from '../../src/client/runtime/browser-hub/arg-gaps.js'

test('null means "the person did not give it"; an empty string and other values are values', () => {
  expect(unsaid({ op: 'rename', title: null })).toEqual(['title'])
  expect(unsaid({ op: 'move', folder: '' })).toEqual([]) // an empty folder is a real choice: none
  expect(unsaid({ op: 'list', limit: 0, unread: false })).toEqual([])
  expect(unsaid(null)).toEqual([])
  expect(unsaid(undefined)).toEqual([])
})

test('the rule tells the model to write null and never to repeat the request as a value', () => {
  expect(ARG_RULE).toContain('null')
  expect(ARG_RULE).toContain('Never repeat the request')
})

test('the text "null" is a gap too, and an id the tool fills in itself is not one', () => {
  expect(unsaid({ op: 'rename', title: 'null' })).toEqual(['title'])
  expect(unsaid({ op: 'rename', title: ' Undefined ' })).toEqual(['title'])
  expect(unsaid({ op: 'rename', id: null, title: 'Specs' }, 'chat_manage')).toEqual([]) // the chat it is in
  expect(unsaid({ chat: 'null' }, 'zod_open')).toEqual([])
  expect(unsaid({ op: 'move', id: null, folder: null }, 'chat_manage')).toEqual(['folder'])
})

test('a call text is read as an object, and anything else is no arguments', async () => {
  const { parseArgs } = await import('../../src/client/runtime/browser-hub/arg-gaps.js')
  expect(parseArgs('{"op":"clear"}')).toEqual({ op: 'clear' })
  for (const bad of ['', 'null', '[1]', '"x"', '{oops', undefined]) expect(parseArgs(bad)).toEqual({})
})
