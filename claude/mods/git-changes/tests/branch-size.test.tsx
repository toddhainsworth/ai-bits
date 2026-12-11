import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import type { LineCounts } from '../types'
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

type Git = Record<string, { exitCode?: number; stdout: string }>

const ok = (stdout: string) => ({ stdout })
const fails = { exitCode: 1, stdout: '' }

const ON_STAGING: Git = {
  'rev-parse --show-toplevel': ok('/repo'),
  'rev-parse --verify --quiet refs/remotes/origin/staging': ok('abc'),
  'merge-base origin/staging HEAD': ok('base123'),
  'diff --numstat -z base123': ok(['150\t30\tsrc/a.ts', '900\t400\tyarn.lock', '-\t-\tlogo.png', ''].join('\0')),
  'ls-files --others --exclude-standard -z': ok(['src/new.ts', 'package-lock.json', ''].join('\0')),
  'diff --no-index --numstat -- /dev/null src/new.ts': { exitCode: 1, stdout: '40\t0\t/dev/null => src/new.ts\n' },
}

// Each test stands for the engine: git answers from the table, anything unlisted fails.
// Returns the git commands run, as they're asked.
const fakeGit = (on: On, git: Git): string[] => {
  const runs: string[] = []
  on('command.register', () => ({ value: { command: 'changes' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.run', (_, e) => {
    const command = e.argv.slice(1).join(' ')
    runs.push(command)
    const answer = git[command] ?? fails
    return {
      value: { exitCode: answer.exitCode ?? 0, stdout: answer.stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
    }
  })

  return runs
}

// The test environment has the timer, but the mod's type lib doesn't declare it.
declare function setTimeout(callback: () => void, ms: number): unknown

// The session start's refresh runs in the background; the wait lets it land.
const startSession = async ($: Engine) => {
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await new Promise<void>(resolve => setTimeout(resolve, 20))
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
  fakeGit(on, ON_STAGING)
  await startSession($)

  const ui = await $.ui.mount(BAND)
  expect((await ui.find({ type: 'Text', text: /^Changes:/ }))?.text).toBe('Changes: +190 | −30')
  expect((await ui.find({ type: 'Text', text: /^\+190$/ }))?.props.color).toBe('diffAdded')
  expect((await ui.find({ type: 'Text', text: /^−30$/ }))?.props.color).toBe('diffRemoved')
  await ui.unmount()
})

test('with no remote base the band counts what is uncommitted', async ($, on) => {
  fakeGit(on, {
    'rev-parse --show-toplevel': ok('/repo'),
    'diff --numstat -z HEAD': ok(['3\t2\tsrc/a.ts', ''].join('\0')),
    'ls-files --others --exclude-standard -z': ok(''),
  })
  await startSession($)

  const ui = await $.ui.mount(BAND)
  expect((await ui.find({ type: 'Text', text: /^Changes:/ }))?.text).toBe('Changes: +3 | −2')
  await ui.unmount()
})

test('the band stays empty on a clean branch', async ($, on) => {
  fakeGit(on, {
    'rev-parse --show-toplevel': ok('/repo'),
    'diff --numstat -z HEAD': ok(''),
    'ls-files --others --exclude-standard -z': ok(''),
  })
  await startSession($)

  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Text', text: /Changes:/ })).toBeUndefined()
  await ui.unmount()
})

test('the band stays empty outside a repo', async ($, on) => {
  fakeGit(on, {})
  await startSession($)

  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Text', text: /Changes:/ })).toBeUndefined()
  await ui.unmount()
})

test('the band gives way to a survey', async ($, on) => {
  fakeGit(on, ON_STAGING)
  await startSession($)

  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, hasSurvey: true } })
  expect(await ui.find({ type: 'Text', text: /Changes:/ })).toBeUndefined()
  await ui.unmount()
})

test('switched off, the band draws nothing and runs no git', { options: { showChangesBand: false } }, async ($, on) => {
  const runs = fakeGit(on, ON_STAGING)
  await startSession($)

  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Text', text: /Changes:/ })).toBeUndefined()
  expect(runs).toEqual([])
  await ui.unmount()
})
