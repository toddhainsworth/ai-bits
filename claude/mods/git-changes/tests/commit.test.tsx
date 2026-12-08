import { expect, test } from 'claude-code/testing'

import type { Snapshot } from '../types'
import { commitPrompt, isWorkBranch } from '../hooks/commit-prompt'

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

const repoOn = (branch: string, files: Extract<Snapshot, { state: 'repo' }>['files']): Snapshot => ({
  state: 'repo',
  branch: { name: branch },
  files,
})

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

test('a clean working tree shows no button', async ($, on) => {
  on('state.get', seed(repoOn('main', [])))

  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ type: 'Button' })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /clean/ }))?.text).toBe('Working tree clean.')
  await ui.unmount()
})
