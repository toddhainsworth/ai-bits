import type { ChangedFile, FileDiff } from '../types'

const FILE_PREFIX = 'file:'
const LINE_PREFIX = 'line:'

export const FEEDBACK_KEY = 'feedback'

export const fileKey = (path: string): string => `${FILE_PREFIX}${path}`

// One diff is open at a time, so a line's index in it is address enough.
export const lineKey = (index: number): string => `${LINE_PREFIX}${index}`

export const pathOfKey = (key: string | undefined): string | undefined =>
  key?.startsWith(FILE_PREFIX) ? key.slice(FILE_PREFIX.length) : undefined

export const lineOfKey = (key: string | undefined): number | undefined =>
  key?.startsWith(LINE_PREFIX) ? Number(key.slice(LINE_PREFIX.length)) : undefined

/** The keys j/k walk, in order: each file row, with the open diff's lines after its own row. */
export const walkableKeys = (files: readonly ChangedFile[], diff: FileDiff): string[] =>
  files.flatMap(file => {
    if (diff.state !== 'ready' || diff.path !== file.path) return [fileKey(file.path)]

    const lines = diff.lines.flatMap((line, index) => (line.kind === 'hunk' ? [] : [lineKey(index)]))
    return [fileKey(file.path), ...lines]
  })

/** The key a step lands on, held at either end; from no key it starts at the first. */
export const steppedKey = (keys: readonly string[], current: string | undefined, step: 1 | -1): string | undefined => {
  const at = current === undefined ? -1 : keys.indexOf(current)
  if (at === -1) return keys[0]

  return keys[Math.min(keys.length - 1, Math.max(0, at + step))]
}
