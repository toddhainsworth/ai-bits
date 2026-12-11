import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import type { LineCounts } from '../types'
import { budgetLevel, budgetLines, isGenerated } from '../hooks/budget'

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
const fakeGit = (on: On, git: Git) => {
  on('command.register', () => ({ value: { command: 'changes' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.run', (_, e) => {
    const answer = git[e.argv.slice(1).join(' ')] ?? fails
    return {
      value: { exitCode: answer.exitCode ?? 0, stdout: answer.stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
    }
  })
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

test('budgetLines adds and removes, skipping binary and generated files', () => {
  const counts = new Map<string, LineCounts>([
    ['src/a.ts', { added: 120, removed: 30 }],
    ['logo.png', 'binary'],
    ['yarn.lock', { added: 900, removed: 400 }],
    ['README.md', { added: 0, removed: 10 }],
  ])

  expect(budgetLines(counts)).toBe(160)
})

test('budgetLevel turns amber at 200 and red at 400', () => {
  expect([0, 199, 200, 399, 400, 1000].map(budgetLevel)).toEqual(['ok', 'ok', 'warn', 'warn', 'over', 'over'])
})

test('the band counts the branch and untracked files against the merge-base, skipping generated files', async ($, on) => {
  fakeGit(on, ON_STAGING)
  await startSession($)

  const ui = await $.ui.mount(BAND)
  const lines = await ui.find({ type: 'Text', text: /lines$/ })
  expect(lines?.text).toBe('220/400 lines')
  expect(lines?.props.color).toBe('warning')
  expect(await ui.find({ type: 'Text', text: 'vs origin/staging' })).toBeDefined()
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
  expect((await ui.find({ type: 'Text', text: /lines$/ }))?.props.color).toBe('success')
  expect(await ui.find({ type: 'Text', text: 'vs HEAD' })).toBeDefined()
  await ui.unmount()
})

test('the band stays empty on a clean branch', async ($, on) => {
  fakeGit(on, {
    'rev-parse --show-toplevel': ok('/repo'),
    'diff --numstat -z HEAD': ok(''),
    'ls-files --others --exclude-standard -z': ok(''),
  })
  await startSession($)

  const clean = await $.ui.mount(BAND)
  expect(await clean.find({ type: 'Text', text: /Diff budget/ })).toBeUndefined()
  await clean.unmount()
})

test('the band stays empty outside a repo', async ($, on) => {
  fakeGit(on, {})
  await startSession($)

  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Text', text: /Diff budget/ })).toBeUndefined()
  await ui.unmount()
})

test('the band gives way to a survey', async ($, on) => {
  fakeGit(on, ON_STAGING)
  await startSession($)

  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, hasSurvey: true } })
  expect(await ui.find({ type: 'Text', text: /Diff budget/ })).toBeUndefined()
  await ui.unmount()
})
