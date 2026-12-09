import { expect, test } from 'claude-code/testing'

import type { ChangedFile, FeedbackEntry, FileDiff, Snapshot } from '../types'
import { MAX_DIFF_LINES, parsePatch } from '../hooks/diff'

const PANE = {
  plugin: 'git-changes',
  component: 'Pane',
  requestId: 'git-changes',
  surface: 'terminal',
  props: {
    title: 'Changes',
    isFocused: false,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const PATCH = [
  'diff --git a/src/app.ts b/src/app.ts',
  'index 1111111..2222222 100644',
  '--- a/src/app.ts',
  '+++ b/src/app.ts',
  '@@ -10,3 +10,4 @@ export function main() {',
  ' const a = 1',
  '-const b = 2',
  '+const b = 3',
  '+\tconst c = 4\r',
  ' return a',
  '\\ No newline at end of file',
  '',
].join('\n')

const MODIFIED: ChangedFile = { path: 'src/app.ts', status: 'modified', lines: { added: 2, removed: 1 } }
const UNTRACKED: ChangedFile = { path: 'notes.md', status: 'untracked' }

const REPO_ROOT = '/work/repo'

// Answers git's repo-root lookup as a repository at REPO_ROOT, and every other git call with `stdout`.
const gitAnswer = (argv: readonly string[], stdout: string, exitCode = 0) =>
  argv[1] === 'rev-parse' ? ran(`${REPO_ROOT}\n`) : ran(stdout, exitCode)

const OPEN_PANE = { id: 'git-changes', title: 'Changes', isShown: true, isFocused: true, isPlaced: true }

const repoWith = (files: ChangedFile[]): Snapshot => ({ state: 'repo', branch: { name: 'feature/x' }, files })

const ran = (stdout: string, exitCode = 0) => ({
  exitCode,
  stdout,
  stderr: '',
  isStdoutTruncated: false,
  isStderrTruncated: false,
})

// The stored form of a seeded value, or undefined to leave the read to the kit's own store.
const seeded = (key: string, snapshot: Snapshot, diff?: FileDiff) => {
  if (key === 'snapshot') return { value: { value: { shape: 'snapshot-1', value: snapshot }, version: 1 } }
  if (key === 'diff' && diff) return { value: { value: { shape: 'diff-1', value: diff }, version: 1 } }
  return undefined
}

test('parsePatch numbers lines from the hunk header and skips file headers', () => {
  expect(parsePatch(PATCH)).toEqual([
    { kind: 'hunk', text: '@@ -10,3 +10,4 @@ export function main() {' },
    { kind: 'context', text: 'const a = 1', oldLine: 10, newLine: 10 },
    { kind: 'removed', text: 'const b = 2', oldLine: 11 },
    { kind: 'added', text: 'const b = 3', newLine: 11 },
    { kind: 'added', text: '    const c = 4', newLine: 12 },
    { kind: 'context', text: 'return a', oldLine: 12, newLine: 13 },
  ])
})

test('parsePatch keeps removed lines that look like file headers', () => {
  const lines = parsePatch(['@@ -1,2 +1 @@', '--- a heading rule', '+++ plus', ''].join('\n'))

  expect(lines.map(line => line.kind)).toEqual(['hunk', 'removed', 'added'])
  expect(lines[1]?.text).toBe('-- a heading rule')
})

test('each changed file is a focusable row', async ($, on) => {
  on('state.get', (_, e, next) => seeded(e.key, repoWith([MODIFIED])) ?? next(e))

  const ui = await $.ui.mount(PANE)
  expect((await ui.find({ key: 'file:src/app.ts' }))?.text).toContain('src/app.ts')
  await ui.unmount()
})

test('pressing a file row shows its diff and widens the pane', async ($, on) => {
  const calls: { argv: readonly string[]; cwd?: string }[] = []
  const opened: (number | undefined)[] = []
  on('state.get', (_, e, next) => seeded(e.key, repoWith([MODIFIED])) ?? next(e))
  on('process.run', (_, e) => {
    calls.push({ argv: e.argv, cwd: e.init?.cwd })
    return { value: gitAnswer(e.argv, PATCH) }
  })
  on('ui.panes', () => ({ value: [OPEN_PANE] }))
  on('ui.open', (_, e) => {
    opened.push(e.columns)
    return { value: { isPlaced: true } }
  })

  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'file:src/app.ts' })

  expect(calls).toEqual([
    { argv: ['git', 'rev-parse', '--show-toplevel'], cwd: undefined },
    { argv: ['git', 'diff', '--no-color', '--no-ext-diff', 'HEAD', '--', 'src/app.ts'], cwd: REPO_ROOT },
  ])
  expect(opened).toEqual([120])
  expect((await ui.find({ type: 'Text', text: 'const b = 3' }))?.text).toBe('const b = 3')
  await ui.unmount()
})

test('pressing the open file again collapses it and narrows the pane', async ($, on) => {
  const opened: (number | undefined)[] = []
  on('state.get', (_, e, next) => seeded(e.key, repoWith([MODIFIED])) ?? next(e))
  on('process.run', (_, e) => ({ value: gitAnswer(e.argv, PATCH) }))
  on('ui.panes', () => ({ value: [OPEN_PANE] }))
  on('ui.open', (_, e) => {
    opened.push(e.columns)
    return { value: { isPlaced: true } }
  })

  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'file:src/app.ts' })
  await ui.press({ key: 'file:src/app.ts' })

  expect(opened).toEqual([120, 48])
  expect(await ui.find({ type: 'Text', text: 'const b = 3' })).toBeUndefined()
  await ui.unmount()
})

test('a closed pane is not reopened to resize it', async ($, on) => {
  let opens = 0
  on('state.get', (_, e, next) => seeded(e.key, repoWith([MODIFIED])) ?? next(e))
  on('process.run', (_, e) => ({ value: gitAnswer(e.argv, PATCH) }))
  on('ui.panes', () => ({ value: [] }))
  on('ui.open', () => {
    opens++
    return { value: { isPlaced: true } }
  })

  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'file:src/app.ts' })

  expect(opens).toBe(0)
  await ui.unmount()
})

test('an untracked file is diffed against /dev/null', async ($, on) => {
  const argv: (readonly string[])[] = []
  on('state.get', (_, e, next) => seeded(e.key, repoWith([UNTRACKED])) ?? next(e))
  on('process.run', (_, e) => {
    argv.push(e.argv)
    return { value: gitAnswer(e.argv, ['@@ -0,0 +1 @@', '+hello', ''].join('\n'), 1) }
  })
  on('ui.panes', () => ({ value: [] }))

  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'file:notes.md' })

  expect(argv[1]).toEqual(['git', 'diff', '--no-index', '--no-color', '--no-ext-diff', '--', '/dev/null', 'notes.md'])
  expect((await ui.find({ type: 'Text', text: 'hello' }))?.text).toBe('hello')
  await ui.unmount()
})

test('a binary file says so instead of drawing lines', async ($, on) => {
  on('state.get', (_, e, next) => seeded(e.key, repoWith([MODIFIED]), { state: 'binary', path: 'src/app.ts' }) ?? next(e))

  const ui = await $.ui.mount(PANE)
  expect((await ui.find({ type: 'Text', text: 'Binary file.' }))?.text).toBe('Binary file.')
  await ui.unmount()
})

test('a diff past the cap says how many lines it left out', async ($, on) => {
  const added = Array.from({ length: MAX_DIFF_LINES + 5 }, (_, i) => `+line ${i}`)
  const lines = parsePatch(['@@ -0,0 +1 @@', ...added].join('\n'))
  const diff: FileDiff = {
    state: 'ready',
    path: 'src/app.ts',
    lines: lines.slice(0, MAX_DIFF_LINES),
    hidden: lines.length - MAX_DIFF_LINES,
  }
  on('state.get', (_, e, next) => seeded(e.key, repoWith([MODIFIED]), diff) ?? next(e))

  const ui = await $.ui.mount(PANE)
  expect((await ui.find({ type: 'Text', text: /more lines/ }))?.text).toBe('… 6 more lines not shown')
  await ui.unmount()
})

const READY: FileDiff = { state: 'ready', path: 'src/app.ts', lines: parsePatch(PATCH), hidden: 0 }

test('each diff line is a focusable row; hunk headers are not', async ($, on) => {
  on('state.get', (_, e, next) => seeded(e.key, repoWith([MODIFIED]), READY) ?? next(e))

  const ui = await $.ui.mount(PANE)
  expect((await ui.find({ key: 'line:3' }))?.text).toContain('const b = 3')
  expect(await ui.find({ key: 'line:0' })).toBeUndefined()
  await ui.unmount()
})

test('pressing a line opens a feedback input under it, and submitting collects the comment in the pane', async ($, on) => {
  let fills = 0
  on('state.get', (_, e, next) => seeded(e.key, repoWith([MODIFIED]), READY) ?? next(e))
  on('prompt.fill', () => {
    fills++
    return { isFilled: true }
  })

  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'line:3' })
  expect(await ui.find({ key: 'feedback' })).toBeDefined()

  await ui.input({ key: 'feedback', text: ' use a named constant ' })

  expect(fills).toBe(0)
  expect(await ui.find({ key: 'feedback' })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /Feedback \(1\)/ }))?.text).toBe('Feedback (1)')
  expect((await ui.find({ type: 'Text', text: /use a named constant/ }))?.text).toBe(
    'src/app.ts line 11: use a named constant',
  )
  expect((await ui.find({ key: 'line:3' }))?.text).toContain('●')
  await ui.unmount()
})

test('submitting empty feedback closes the input without touching the prompt', async ($, on) => {
  let fills = 0
  on('state.get', (_, e, next) => seeded(e.key, repoWith([MODIFIED]), READY) ?? next(e))
  on('prompt.fill', () => {
    fills++
    return { isFilled: true }
  })

  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'line:2' })
  await ui.input({ key: 'feedback', text: '   ' })

  expect(fills).toBe(0)
  expect(await ui.find({ key: 'feedback' })).toBeUndefined()
  await ui.unmount()
})

// The pending list as never written until the mod writes it; from then on the kit's own store answers.
const unlessWritten = <T extends { value?: { version: number } }>(stored: T, entries: FeedbackEntry[]) =>
  (stored.value?.version ?? 0) > 0 ? stored : { value: { value: { shape: 'entries-1', value: entries }, version: 0 } }

const ENTRIES: FeedbackEntry[] = [
  { path: 'src/app.ts', line: { kind: 'added', text: 'const b = 3', newLine: 11 }, comment: 'use a named constant' },
  { path: 'README.md', line: { kind: 'removed', text: 'old intro', oldLine: 2 }, comment: 'keep this' },
]

test('no feedback section shows while nothing is pending', async ($, on) => {
  on('state.get', (_, e, next) => seeded(e.key, repoWith([MODIFIED])) ?? next(e))

  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ key: 'paste-feedback' })).toBeUndefined()
  await ui.unmount()
})

test('pasting appends every pending comment to the prompt and empties the list', async ($, on) => {
  const filled: { text: string; mode?: string }[] = []
  on('state.get', async (_, e, next) =>
    e.key === 'entries' ? unlessWritten(await next(e), ENTRIES) : (seeded(e.key, repoWith([MODIFIED])) ?? next(e)),
  )
  on('prompt.read', () => ({ value: { text: 'Please address:', cursor: 15 } }))
  on('prompt.fill', (_, e) => {
    filled.push({ text: e.text, mode: e.mode })
    return { isFilled: true }
  })

  const ui = await $.ui.mount(PANE)
  expect((await ui.find({ key: 'paste-feedback' }))?.text).toBe('Paste feedback')
  await ui.press({ key: 'paste-feedback' })

  expect(filled).toEqual([
    {
      text: [
        '',
        'Feedback for `src/app.ts` line 11 (`const b = 3`): use a named constant',
        'Feedback for `README.md` removed line 2 (`old intro`): keep this',
      ].join('\n'),
      mode: 'append',
    },
  ])
  expect(await ui.find({ key: 'paste-feedback' })).toBeUndefined()
  await ui.unmount()
})

test('a paste the prompt refuses keeps the comments in the pane', async ($, on) => {
  on('state.get', async (_, e, next) =>
    e.key === 'entries' ? unlessWritten(await next(e), ENTRIES) : (seeded(e.key, repoWith([MODIFIED])) ?? next(e)),
  )
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('prompt.fill', () => ({ isFilled: false, refusal: 'dialog' as const }))
  on('ui.toast', () => ({ value: undefined }))

  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'paste-feedback' })

  expect((await ui.find({ type: 'Text', text: /Feedback \(2\)/ }))?.text).toBe('Feedback (2)')
  await ui.unmount()
})

test('clearing drops the pending comments without touching the prompt', async ($, on) => {
  let fills = 0
  on('state.get', async (_, e, next) =>
    e.key === 'entries' ? unlessWritten(await next(e), ENTRIES) : (seeded(e.key, repoWith([MODIFIED])) ?? next(e)),
  )
  on('prompt.fill', () => {
    fills++
    return { isFilled: true }
  })

  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'clear-feedback' })

  expect(fills).toBe(0)
  expect(await ui.find({ key: 'paste-feedback' })).toBeUndefined()
  await ui.unmount()
})
