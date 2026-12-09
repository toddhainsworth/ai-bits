import { expect, test } from 'claude-code/testing'

import type { ChangedFile, FileDiff } from '../types'
import { fileKey, lineKey, lineOfKey, pathOfKey, steppedKey, walkableKeys } from '../hooks/navigation'

const KEYS = ['a', 'b', 'c']

const FILES: ChangedFile[] = [
  { path: 'a.ts', status: 'modified' },
  { path: 'b.ts', status: 'modified' },
]

test('stepping moves to the neighbouring key', () => {
  expect(steppedKey(KEYS, 'b', 1)).toBe('c')
  expect(steppedKey(KEYS, 'b', -1)).toBe('a')
})

test('stepping holds at either end of the list', () => {
  expect(steppedKey(KEYS, 'c', 1)).toBe('c')
  expect(steppedKey(KEYS, 'a', -1)).toBe('a')
})

test('stepping from no key, or one no longer listed, starts at the first', () => {
  expect(steppedKey(KEYS, undefined, -1)).toBe('a')
  expect(steppedKey(KEYS, 'gone', 1)).toBe('a')
  expect(steppedKey([], undefined, 1)).toBeUndefined()
})

test('with no diff open only the file rows are walked', () => {
  expect(walkableKeys(FILES, { state: 'collapsed' })).toEqual(['file:a.ts', 'file:b.ts'])
  expect(walkableKeys(FILES, { state: 'loading', path: 'a.ts' })).toEqual(['file:a.ts', 'file:b.ts'])
})

test("an open diff's lines follow its file row, hunk headers skipped", () => {
  const diff: FileDiff = {
    state: 'ready',
    path: 'a.ts',
    hidden: 0,
    lines: [
      { kind: 'hunk', text: '@@ -1 +1 @@' },
      { kind: 'removed', text: 'x', oldLine: 1 },
      { kind: 'added', text: 'y', newLine: 1 },
    ],
  }

  expect(walkableKeys(FILES, diff)).toEqual(['file:a.ts', 'line:1', 'line:2', 'file:b.ts'])
})

test('keys read back as the file or line they address', () => {
  expect(pathOfKey(fileKey('src/a b.ts'))).toBe('src/a b.ts')
  expect(lineOfKey(lineKey(7))).toBe(7)
  expect(pathOfKey(lineKey(7))).toBeUndefined()
  expect(lineOfKey('commit')).toBeUndefined()
})
