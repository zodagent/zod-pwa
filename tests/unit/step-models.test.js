import { expect, test } from 'bun:test'
import { byLine, groupModel, stepModel } from '../../src/client/three/canvas/stepModels.js'

const by = (chose, wrote) => ({ by: { ...(chose ? { chose } : {}), ...(wrote ? { wrote } : {}) } })

test('a step carries the short name of the model that wrote it, or the one that chose it', () => {
  expect(stepModel(by('typesafe/jev-1.16', 'deepseek/deepseek-v4.1-flash-1214'))).toBe('deepseek-v4.1-flash-1214')
  expect(stepModel(by('typesafe/jev-1.16', ''))).toBe('jev-1.16')
  expect(stepModel({})).toBe('') // an older chat: no tag
  expect(stepModel(null)).toBe('')
})

test('a line of several steps shows one model, or how many when they differ', () => {
  const a = by('', 'deepseek/deepseek-v4.1-flash-1214'),
    b = by('', 'anthropic/claude-sonnet-5-5')
  expect(groupModel([a, a, {}])).toBe('deepseek-v4.1-flash-1214')
  expect(groupModel([a, b])).toBe('2 models')
  expect(groupModel([{}, {}])).toBe('')
})

test('the opened block says who chose and who wrote, in plain words', () => {
  expect(byLine(by('typesafe/jev-1.16', 'deepseek/deepseek-v4.1-flash-1214'))).toBe(
    'Chosen by jev-1.16, written by deepseek-v4.1-flash-1214',
  )
  expect(byLine(by('', 'deepseek/deepseek-v4.1-flash-1214'))).toBe('Chosen and written by deepseek-v4.1-flash-1214')
  expect(byLine({})).toBe('')
})
