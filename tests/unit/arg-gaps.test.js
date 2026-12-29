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
