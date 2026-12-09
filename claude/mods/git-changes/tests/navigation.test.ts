import { expect, test } from 'claude-code/testing'

import { steppedPath } from '../hooks/navigation'

const PATHS = ['a.ts', 'b.ts', 'c.ts']

test('stepping moves to the neighbouring file', () => {
  expect(steppedPath(PATHS, 'b.ts', 1)).toBe('c.ts')
  expect(steppedPath(PATHS, 'b.ts', -1)).toBe('a.ts')
})

test('stepping holds at either end of the list', () => {
  expect(steppedPath(PATHS, 'c.ts', 1)).toBe('c.ts')
  expect(steppedPath(PATHS, 'a.ts', -1)).toBe('a.ts')
})

test('stepping from no file, or one no longer listed, starts at the first', () => {
  expect(steppedPath(PATHS, undefined, -1)).toBe('a.ts')
  expect(steppedPath(PATHS, 'gone.ts', 1)).toBe('a.ts')
  expect(steppedPath([], undefined, 1)).toBeUndefined()
})
