import { expect, test } from 'claude-code/testing'

import type { FeedbackTarget, FileDiff } from '../types'
import { appendedToDraft, feedbackBlock, feedbackText, hasFeedback, relocatedTarget } from '../hooks/feedback'

test('feedback on an added or context line names its new line number and quotes it', () => {
  const line = { kind: 'added', text: '  const b = 3', newLine: 12 } as const

  expect(feedbackText('src/app.ts', line, 'use a constant')).toBe(
    'Feedback for `src/app.ts` line 12 (`const b = 3`): use a constant',
  )
})

test('feedback on a removed line names its old line number', () => {
  const line = { kind: 'removed', text: 'const b = 2', oldLine: 11 } as const

  expect(feedbackText('src/app.ts', line, 'keep this')).toBe(
    'Feedback for `src/app.ts` removed line 11 (`const b = 2`): keep this',
  )
})

test('a blank line is not quoted', () => {
  const line = { kind: 'context', text: '   ', oldLine: 4, newLine: 5 } as const

  expect(feedbackText('a.md', line, 'add a heading')).toBe('Feedback for `a.md` line 5: add a heading')
})

test('a line holding backticks is quoted with double backticks', () => {
  const line = { kind: 'added', text: 'const s = `hi`', newLine: 1 } as const

  expect(feedbackText('a.ts', line, 'ok')).toBe('Feedback for `a.ts` line 1 (`` const s = `hi` ``): ok')
})

test('a long line is cut in the quote', () => {
  const line = { kind: 'added', text: 'x'.repeat(200), newLine: 1 } as const

  expect(feedbackText('a.ts', line, 'ok')).toBe(`Feedback for \`a.ts\` line 1 (\`${'x'.repeat(79)}…\`): ok`)
})

test('each piece of feedback starts on its own line of the draft', () => {
  expect(appendedToDraft('', 'A')).toBe('A')
  expect(appendedToDraft('first\n', 'A')).toBe('A')
  expect(appendedToDraft('first', 'A')).toBe('\nA')
})

test('the pending block is one line per entry, in the order they were left', () => {
  const entries = [
    { path: 'a.ts', line: { kind: 'added', text: 'x', newLine: 3 } as const, comment: 'one' },
    { path: 'b.ts', line: { kind: 'removed', text: 'y', oldLine: 9 } as const, comment: 'two' },
  ]

  expect(feedbackBlock(entries)).toBe(
    ['Feedback for `a.ts` line 3 (`x`): one', 'Feedback for `b.ts` removed line 9 (`y`): two'].join('\n'),
  )
})

test('a line has feedback only when path, side, number and text all match', () => {
  const line = { kind: 'added', text: 'x', newLine: 3 } as const
  const entries = [{ path: 'a.ts', line, comment: 'c' }]

  expect(hasFeedback(entries, 'a.ts', line)).toBe(true)
  expect(hasFeedback(entries, 'b.ts', line)).toBe(false)
  expect(hasFeedback(entries, 'a.ts', { kind: 'added', text: 'x', newLine: 4 })).toBe(false)
  expect(hasFeedback(entries, 'a.ts', { kind: 'context', text: 'x', oldLine: 3, newLine: 3 })).toBe(false)
})

const OPEN: FeedbackTarget = {
  state: 'open',
  path: 'a.ts',
  index: 2,
  line: { kind: 'added', text: 'const b = 3', newLine: 11 },
}

const diffOf = (texts: string[]): FileDiff => ({
  state: 'ready',
  path: 'a.ts',
  hidden: 0,
  lines: [
    { kind: 'hunk', text: '@@ -1 +1 @@' },
    ...texts.map((text, i) => ({ kind: 'added' as const, text, newLine: 20 + i })),
  ],
})

test('an open input follows its line when the diff reloads with lines above it', () => {
  expect(relocatedTarget(OPEN, diffOf(['new line', 'another', 'const b = 3']))).toEqual({
    ...OPEN,
    index: 3,
    line: { kind: 'added', text: 'const b = 3', newLine: 22 },
  })
})

test('of several matching lines, the input takes the one nearest where it was', () => {
  const relocated = relocatedTarget(OPEN, diffOf(['const b = 3', 'x', 'y', 'z', 'const b = 3']))

  expect(relocated.state === 'open' ? relocated.index : undefined).toBe(1)
})

test('an open input closes when its line is gone or the diff no longer shows', () => {
  expect(relocatedTarget(OPEN, diffOf(['something else']))).toEqual({ state: 'closed' })
  expect(relocatedTarget(OPEN, { state: 'binary', path: 'a.ts' })).toEqual({ state: 'closed' })
  expect(relocatedTarget({ state: 'closed' }, diffOf([]))).toEqual({ state: 'closed' })
})
