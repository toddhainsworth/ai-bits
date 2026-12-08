import { expect, test } from 'claude-code/testing'

import { parsePullRequests, touchesPullRequest } from '../hooks/pull-request'

const PR = { number: 2, url: 'https://github.com/o/r/pull/2', state: 'MERGED', isDraft: false }

test('parsePullRequests takes the newest PR gh lists', () => {
  expect(parsePullRequests(JSON.stringify([PR, { ...PR, number: 1 }]))).toEqual(PR)
})

test('parsePullRequests gives nothing for no PRs, bad JSON or an unknown shape', () => {
  expect(parsePullRequests('[]')).toBeUndefined()
  expect(parsePullRequests('not json')).toBeUndefined()
  expect(parsePullRequests(JSON.stringify([{ ...PR, state: 'DRAFT' }]))).toBeUndefined()
  expect(parsePullRequests(JSON.stringify({ number: 2 }))).toBeUndefined()
})

test('pushes and gh pr commands invalidate the cached PR', () => {
  expect(touchesPullRequest('git push -u origin feature/x')).toBe(true)
  expect(touchesPullRequest('gh pr create --draft --base main')).toBe(true)
  expect(touchesPullRequest('git status && gh  pr view')).toBe(true)
  expect(touchesPullRequest('git pushd')).toBe(false)
  expect(touchesPullRequest('gh issue list')).toBe(false)
})
