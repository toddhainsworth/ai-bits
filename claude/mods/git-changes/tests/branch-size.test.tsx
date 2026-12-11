import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import type { BranchSize, LineCounts } from '../types'
import { branchSize, isGenerated } from '../hooks/branch-size'

const BAND = {
  plugin: 'git-changes',
  component: 'AbovePrompt',
  surface: 'terminal',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

type Answer = { exitCode?: number; stdout: string }
type Git = Record<string, Answer>

const ok = (stdout: string): Answer => ({ stdout })
const FAILS: Answer = { exitCode: 128, stdout: '' }

const grepOf = (paths: string[]) => ['--literal-pathspecs', 'grep', '--untracked', '-I', '-c', '-z', '', '--', ...paths].join(' ')

const IN_REPO: Git = {
  'rev-parse --is-inside-work-tree': ok('true'),
  'rev-parse --show-toplevel': ok('/repo'),
  'rev-parse --verify --quiet HEAD': ok('head123'),
  'ls-files --others --exclude-standard -z': ok(''),
}

const ON_STAGING: Git = {
  ...IN_REPO,
  'rev-parse --verify --quiet refs/remotes/origin/staging': ok('abc'),
  'merge-base origin/staging HEAD': ok('base123'),
  'diff --numstat -z base123': ok(['150\t30\tsrc/a.ts', '900\t400\tyarn.lock', '-\t-\tlogo.png', ''].join('\0')),
  'ls-files --others --exclude-standard -z': ok(['src/new.ts', 'package-lock.json', ''].join('\0')),
  [grepOf(['src/new.ts'])]: ok('src/new.ts\x0040\n'),
}

const counted = (added: number, removed: number): BranchSize => ({ state: 'counted', added, removed })

// The test stands for the engine: git answers from `fake.git`, anything unlisted fails. A held command waits for
// its release, answering what the table said when it was asked.
type Fake = { git: Git; runs: string[]; published: BranchSize[]; hold?: { command: string; release: Promise<void> } }

const fakeEngine = (on: On, git: Git): Fake => {
  const fake: Fake = { git, runs: [], published: [] }
  on('command.register', () => ({ value: { command: 'changes' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', () => ({ result: {} }))
  on('state.set', (_, e, next) => {
    if (e.key === 'branchSize') fake.published.push(e.value.value)
    return next(e)
  })
  on('process.run', async (_, e) => {
    const command = e.argv.slice(1).join(' ')
    fake.runs.push(command)
    const answer = fake.git[command] ?? FAILS
    if (fake.hold?.command === command) await fake.hold.release

    return {
      value: { exitCode: answer.exitCode ?? 0, stdout: answer.stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
    }
  })

  return fake
}

// The test environment has the timer, but the mod's type lib doesn't declare it.
declare function setTimeout(callback: () => void, ms: number): unknown

// Refreshes run in the background: wait for what they should do, for up to a second.
const waitFor = async (isDone: () => boolean): Promise<void> => {
  for (let tries = 0; tries < 200 && !isDone(); tries++) await new Promise<void>(resolve => setTimeout(resolve, 5))
  expect(isDone()).toBe(true)
}

const hasPublished = (fake: Fake, count: number) => () => fake.published.length >= count

const startSession = ($: Engine) => $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })

const bandText = async ($: Engine, props: { hasSurvey?: boolean } = {}) => {
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, ...props } })
  const text = (await ui.find({ type: 'Text', text: /^Diff:/ }))?.text
  await ui.unmount()
  return text
}

test('lockfiles and snapshots are generated', () => {
  expect(['yarn.lock', 'web/package-lock.json', 'composer.lock', 'tests/__snapshots__/a.test.ts.snap'].every(isGenerated)).toBe(true)
  expect(['src/yarn.ts', 'lock.md', 'snapshot.ts'].some(isGenerated)).toBe(false)
})

test('branchSize totals added and removed lines, skipping binary and generated files', () => {
  const counts = new Map<string, LineCounts>([
    ['src/a.ts', { added: 120, removed: 30 }],
    ['logo.png', 'binary'],
    ['yarn.lock', { added: 900, removed: 400 }],
    ['README.md', { added: 0, removed: 10 }],
  ])

  expect(branchSize(counts)).toEqual({ added: 120, removed: 40 })
})

test('the band counts the branch and untracked files against the merge-base, skipping generated files', async ($, on) => {
  const fake = fakeEngine(on, ON_STAGING)
  await startSession($)
  await waitFor(hasPublished(fake, 1))

  const ui = await $.ui.mount(BAND)
  expect((await ui.find({ type: 'Text', text: /^Diff:/ }))?.text).toBe('Diff: +190 | −30')
  expect((await ui.find({ type: 'Text', text: /^\+190$/ }))?.props.color).toBe('diffAdded')
  expect((await ui.find({ type: 'Text', text: /^−30$/ }))?.props.color).toBe('diffRemoved')
  await ui.unmount()
})

test('untracked files are counted in batches, with no cap', async ($, on) => {
  const paths = Array.from({ length: 250 }, (_, i) => `gen/f${i}.ts`)
  const grepped = (batch: string[]) => ok(batch.map(path => `${path}\x002\n`).join(''))
  const fake = fakeEngine(on, {
    ...IN_REPO,
    'diff --numstat -z HEAD': ok(''),
    'ls-files --others --exclude-standard -z': ok(paths.join('\0')),
    [grepOf(paths.slice(0, 200))]: grepped(paths.slice(0, 200)),
    [grepOf(paths.slice(200))]: grepped(paths.slice(200)),
  })
  await startSession($)
  await waitFor(hasPublished(fake, 1))

  expect(fake.published).toEqual([counted(500, 0)])
})

test('with no remote base the band counts what is uncommitted', async ($, on) => {
  const fake = fakeEngine(on, { ...IN_REPO, 'diff --numstat -z HEAD': ok(['3\t2\tsrc/a.ts', ''].join('\0')) })
  await startSession($)
  await waitFor(hasPublished(fake, 1))

  expect(await bandText($)).toBe('Diff: +3 | −2')
})

test('when the merge-base cannot be found the band falls back to what is uncommitted', async ($, on) => {
  const fake = fakeEngine(on, {
    ...IN_REPO,
    'rev-parse --verify --quiet refs/remotes/origin/staging': ok('abc'),
    'diff --numstat -z HEAD': ok(['4\t1\tsrc/a.ts', ''].join('\0')),
  })
  await startSession($)
  await waitFor(hasPublished(fake, 1))

  expect(fake.runs).toContain('merge-base origin/staging HEAD')
  expect(fake.published).toEqual([counted(4, 1)])
})

test('on an unborn branch the band counts from the empty tree', async ($, on) => {
  const fake = fakeEngine(on, {
    ...IN_REPO,
    'rev-parse --verify --quiet HEAD': FAILS,
    'hash-object -t tree /dev/null': ok('empty123'),
    'diff --numstat -z empty123': ok(['7\t0\tsrc/a.ts', ''].join('\0')),
  })
  await startSession($)
  await waitFor(hasPublished(fake, 1))

  expect(fake.published).toEqual([counted(7, 0)])
})

test('the band stays empty on a clean branch', async ($, on) => {
  const fake = fakeEngine(on, { ...IN_REPO, 'diff --numstat -z HEAD': ok('') })
  await startSession($)
  await waitFor(hasPublished(fake, 1))

  expect(fake.published).toEqual([counted(0, 0)])
  expect(await bandText($)).toBeUndefined()
})

test('the band stays empty outside a repo', async ($, on) => {
  const fake = fakeEngine(on, {})
  await startSession($)
  await waitFor(hasPublished(fake, 1))

  expect(fake.published).toEqual([{ state: 'uncounted' }])
  expect(await bandText($)).toBeUndefined()
})

test('the band gives way to a survey', async ($, on) => {
  const fake = fakeEngine(on, ON_STAGING)
  await startSession($)
  await waitFor(hasPublished(fake, 1))

  expect(await bandText($, { hasSurvey: true })).toBeUndefined()
  expect(await bandText($)).toBe('Diff: +190 | −30')
})

test('a tool call refreshes the band', async ($, on) => {
  const fake = fakeEngine(on, { ...IN_REPO, 'diff --numstat -z HEAD': ok('1\t0\ta.ts\0') })
  await startSession($)
  await waitFor(hasPublished(fake, 1))

  fake.git = { ...fake.git, 'diff --numstat -z HEAD': ok('5\t0\ta.ts\0') }
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  await waitFor(hasPublished(fake, 2))

  expect(fake.published).toEqual([counted(1, 0), counted(5, 0)])
})

test('a failed refresh keeps the last count', async ($, on) => {
  const diff = 'diff --numstat -z HEAD'
  const fake = fakeEngine(on, { ...IN_REPO, [diff]: ok('1\t0\ta.ts\0') })
  await startSession($)
  await waitFor(hasPublished(fake, 1))

  fake.git = { ...fake.git, [diff]: FAILS }
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  await waitFor(() => fake.runs.filter(command => command === diff).length === 2)

  fake.git = { ...fake.git, [diff]: ok('5\t0\ta.ts\0') }
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  await waitFor(hasPublished(fake, 2))

  expect(fake.published).toEqual([counted(1, 0), counted(5, 0)])
})

test('a refresh asked for mid-run loads again once that run settles', async ($, on) => {
  const diff = 'diff --numstat -z HEAD'
  let release = () => {}
  const fake = fakeEngine(on, { ...IN_REPO, [diff]: ok('1\t0\ta.ts\0') })
  fake.hold = { command: diff, release: new Promise<void>(resolve => (release = resolve)) }
  await startSession($)
  await waitFor(() => fake.runs.includes(diff))

  // The edit lands while the first load waits on git, which has already read the old tree.
  fake.git = { ...fake.git, [diff]: ok('5\t0\ta.ts\0') }
  fake.hold = undefined
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  release()
  await waitFor(hasPublished(fake, 2))

  expect(fake.published).toEqual([counted(1, 0), counted(5, 0)])
})

test('switched off, the band draws nothing and runs no git', { options: { showDiffBand: false } }, async ($, on) => {
  const fake = fakeEngine(on, ON_STAGING)
  await startSession($)
  await $.tool.call({ tool: 'Bash', command: 'ls' })

  expect(await bandText($)).toBeUndefined()
  expect(fake.runs).toEqual([])
})
