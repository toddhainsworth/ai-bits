import { expect, test } from 'claude-code/testing'

import type { BranchInfo, Snapshot } from '../types'
import { isWorkBranch, needsPush } from '../hooks/git'
import { commitPrompt, prPrompt } from '../hooks/prompts'

const PANE = {
  plugin: 'git-changes',
  component: 'Pane',
  requestId: 'git-changes',
  surface: 'terminal',
  props: {
    title: 'Changes',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const repoOn = (branch: string | BranchInfo, files: Extract<Snapshot, { state: 'repo' }>['files']): Snapshot => ({
  state: 'repo',
  branch: typeof branch === 'string' ? { name: branch } : branch,
  files,
})

const PUSHED_FEATURE: BranchInfo = {
  name: 'feature/ABC-1_thing',
  upstream: 'origin/feature/ABC-1_thing',
  ahead: 0,
  behind: 0,
  base: { name: 'origin/staging', ahead: 3 },
}

const seed = (snapshot: Snapshot) => () => ({
  value: { value: { shape: 'snapshot-1', value: snapshot }, version: 1 },
})

test('feature, fix, hotfix and epic branches count as work branches', () => {
  expect(['feature/ABC-1_x', 'fix/y', 'hotfix/z', 'epic/w'].every(isWorkBranch)).toBe(true)
  expect(['main', 'develop', 'featurey', '(detached)'].some(isWorkBranch)).toBe(false)
})

test('on the default branch the prompt asks for a branch first', () => {
  const prompt = commitPrompt('main')

  expect(prompt).toContain("I'm on `main`")
  expect(prompt).toContain('`feature/` or `fix/` branch')
  expect(prompt).toContain('Never `git add .`')
})

test('on a work branch the prompt commits in place', () => {
  const prompt = commitPrompt('feature/ABC-1_thing')

  expect(prompt).toContain('Commit the current changes on `feature/ABC-1_thing`')
  expect(prompt).not.toContain('Create a branch')
})

test('pressing the button submits the prompt as the person', async ($, on) => {
  const submitted: { text: string; asUser?: boolean }[] = []
  on('state.get', seed(repoOn('main', [{ path: 'a.ts', status: 'modified', lines: { added: 1, removed: 0 } }])))
  on('prompt.submit', (_, e) => {
    submitted.push({ text: e.text, asUser: e.origin?.kind === 'plugin' ? e.origin.asUser : undefined })
    return { text: e.text }
  })

  const ui = await $.ui.mount(PANE)
  expect((await ui.find({ type: 'Button' }))?.text).toBe('Branch & commit')
  await ui.press({ key: 'commit' })

  expect(submitted).toEqual([{ text: commitPrompt('main'), asUser: true }])
  await ui.unmount()
})

test('a branch needs a push with no upstream or commits ahead of it', () => {
  expect(needsPush({ name: 'feature/x' })).toBe(true)
  expect(needsPush({ ...PUSHED_FEATURE, ahead: 2 })).toBe(true)
  expect(needsPush(PUSHED_FEATURE)).toBe(false)
})

test('the PR prompt targets the short base branch as a draft', () => {
  const prompt = prPrompt('feature/ABC-1_thing', 'origin/staging')

  expect(prompt).toContain('open a draft PR against `staging`')
  expect(prompt).toContain('`gh pr create --draft --base staging`')
  expect(prompt).toContain("Don't force-push")
})

test('pressing the PR button submits the PR prompt', async ($, on) => {
  const submitted: string[] = []
  on('state.get', seed(repoOn(PUSHED_FEATURE, [])))
  on('prompt.submit', (_, e) => {
    submitted.push(e.text)
    return { text: e.text }
  })

  const ui = await $.ui.mount(PANE)
  expect((await ui.find({ key: 'pull-request' }))?.text).toBe('Open PR')
  await ui.press({ key: 'pull-request' })

  expect(submitted).toEqual([prPrompt(PUSHED_FEATURE.name, 'origin/staging')])
  await ui.unmount()
})

test('the PR button reads "Push & open PR" when there is something to push', async ($, on) => {
  on('state.get', seed(repoOn({ ...PUSHED_FEATURE, ahead: 1 }, [])))

  const ui = await $.ui.mount(PANE)
  expect((await ui.find({ key: 'pull-request' }))?.text).toBe('Push & open PR')
  await ui.unmount()
})

test('no PR button off a work branch or with nothing ahead of the base', async ($, on) => {
  let branch: BranchInfo = { ...PUSHED_FEATURE, name: 'main' }
  on('state.get', () => seed(repoOn(branch, []))())

  const onMain = await $.ui.mount(PANE)
  expect(await onMain.find({ key: 'pull-request' })).toBeUndefined()
  await onMain.unmount()

  branch = { ...PUSHED_FEATURE, base: { name: 'origin/staging', ahead: 0 } }
  const nothingAhead = await $.ui.mount(PANE)
  expect(await nothingAhead.find({ key: 'pull-request' })).toBeUndefined()
  await nothingAhead.unmount()
})

test('an open or merged PR hides the PR button and shows a PR line', async ($, on) => {
  const pr = { number: 2, url: 'https://github.com/o/r/pull/2', isDraft: false }
  let state: 'OPEN' | 'MERGED' = 'OPEN'
  on('state.get', () => seed(repoOn({ ...PUSHED_FEATURE, pullRequest: { ...pr, state } }, []))())

  for (const [next, label] of [['OPEN', 'open'], ['MERGED', 'merged']] as const) {
    state = next
    const ui = await $.ui.mount(PANE)
    expect(await ui.find({ key: 'pull-request' })).toBeUndefined()
    expect((await ui.find({ type: 'Text', text: /PR #2/ }))?.text).toContain(`PR #2 ${label}`)
    await ui.unmount()
  }
})

test('a closed PR leaves the PR button so a new one can be opened', async ($, on) => {
  const closed = { number: 2, url: 'https://github.com/o/r/pull/2', state: 'CLOSED', isDraft: false } as const
  on('state.get', seed(repoOn({ ...PUSHED_FEATURE, pullRequest: closed }, [])))

  const ui = await $.ui.mount(PANE)
  expect((await ui.find({ key: 'pull-request' }))?.text).toBe('Open PR')
  await ui.unmount()
})

test('a clean working tree shows no commit button', async ($, on) => {
  on('state.get', seed(repoOn('main', [])))

  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Button' })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /clean/ }))?.text).toBe('Working tree clean.')
  await ui.unmount()
})
