import type { EngineInterface } from 'claude-code'

import type { PullRequest } from '../types'

// The pane polls every few seconds; GitHub only needs asking about once a minute.
const CACHE_MS = 60_000
const STATES: readonly string[] = ['OPEN', 'MERGED', 'CLOSED']

const cache = new Map<string, { at: number; value: PullRequest | undefined }>()

export const forgetPullRequests = (): void => cache.clear()

export const touchesPullRequest = (command: string): boolean => /\bgit\s+push\b|\bgh\s+pr\b/.test(command)

const isPullRequest = (value: unknown): value is PullRequest => {
  if (typeof value !== 'object' || value === null) return false
  const pr = value as Record<string, unknown>
  return (
    typeof pr.number === 'number' &&
    typeof pr.url === 'string' &&
    typeof pr.isDraft === 'boolean' &&
    typeof pr.state === 'string' &&
    STATES.includes(pr.state)
  )
}

/** Parses `gh pr list --json number,url,state,isDraft`: the newest PR, if any. */
export const parsePullRequests = (stdout: string): PullRequest | undefined => {
  try {
    const parsed: unknown = JSON.parse(stdout)
    const [newest] = Array.isArray(parsed) ? parsed : []
    return isPullRequest(newest) ? newest : undefined
  } catch {
    return undefined
  }
}

async function fetchPullRequest($: EngineInterface, branch: string): Promise<PullRequest | undefined> {
  const fields = 'number,url,state,isDraft'
  const argv = ['gh', 'pr', 'list', '--head', branch, '--state', 'all', '--limit', '1', '--json', fields]
  const { exitCode, stdout } = await $.process.run(argv, { timeoutMs: 10_000 })
  return exitCode === 0 ? parsePullRequests(stdout) : undefined
}

export async function pullRequestOf($: EngineInterface, branch: string): Promise<PullRequest | undefined> {
  const cached = cache.get(branch)
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.value

  const value = await fetchPullRequest($, branch)
  cache.set(branch, { at: Date.now(), value })
  return value
}
