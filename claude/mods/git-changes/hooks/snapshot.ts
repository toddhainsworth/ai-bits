import type { EngineInterface } from 'claude-code'

import type { BranchInfo, Budget, ChangedFile, LineCounts, Snapshot } from '../types'
import { budgetLines, isGenerated } from './budget'
import { isWorkBranch, parseNumstat, parseSingleNumstat, parseStatus } from './git'
import { pullRequestOf } from './pull-request'

// Untracked files are counted one git call each; past this they show as "new".
const MAX_UNTRACKED_COUNTED = 30

const TIMEOUT_MS = 10_000

async function findRepoRoot($: EngineInterface): Promise<string | undefined> {
  const { exitCode, stdout } = await $.process.run(['git', 'rev-parse', '--show-toplevel'], { timeoutMs: TIMEOUT_MS })
  return exitCode === 0 ? stdout.trim() : undefined
}

let repoRoot: Promise<string | undefined> | undefined

// Status paths are relative to the repository root, so git runs there rather than wherever the session started.
export async function git($: EngineInterface, args: string[]) {
  repoRoot ??= findRepoRoot($)
  const cwd = await repoRoot
  if (cwd === undefined) repoRoot = undefined

  return $.process.run(['git', ...args], cwd === undefined ? { timeoutMs: TIMEOUT_MS } : { timeoutMs: TIMEOUT_MS, cwd })
}

async function outputOf($: EngineInterface, args: string[]): Promise<string | undefined> {
  const { exitCode, stdout } = await git($, args)
  return exitCode === 0 ? stdout.trim() : undefined
}

async function trackedCounts($: EngineInterface, against = 'HEAD'): Promise<Map<string, LineCounts> | undefined> {
  const { exitCode, stdout } = await git($, ['diff', '--numstat', '-z', against])
  return exitCode === 0 ? parseNumstat(stdout) : undefined
}

// `--no-index` exits 1 when the files differ, which they always do here.
async function untrackedCounts($: EngineInterface, path: string): Promise<LineCounts | undefined> {
  const { stdout } = await git($, ['diff', '--no-index', '--numstat', '--', '/dev/null', path])
  return parseSingleNumstat(stdout)
}

async function untrackedCountsOf($: EngineInterface, paths: string[]): Promise<Map<string, LineCounts>> {
  const entries = await Promise.all(
    paths.slice(0, MAX_UNTRACKED_COUNTED).map(async path => [path, await untrackedCounts($, path)] as const),
  )
  return new Map(entries.filter((entry): entry is [string, LineCounts] => entry[1] !== undefined))
}

async function withLineCounts($: EngineInterface, files: ChangedFile[]): Promise<ChangedFile[]> {
  const untracked = files.filter(f => f.status === 'untracked').map(f => f.path)
  const [tracked, untrackedEntries] = await Promise.all([trackedCounts($), untrackedCountsOf($, untracked)])
  const counts = new Map([...(tracked ?? []), ...untrackedEntries])

  return files.map(f => ({ ...f, lines: counts.get(f.path) }))
}

// Projects with a staging branch take feature PRs there; the rest use the default branch.
async function baseRef($: EngineInterface): Promise<string | undefined> {
  const staging = await outputOf($, ['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/staging'])
  if (staging !== undefined) return 'origin/staging'

  return outputOf($, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])
}

async function baseOf($: EngineInterface, branch: string): Promise<BranchInfo['base']> {
  const base = await baseRef($)
  if (base === undefined || base.endsWith(`/${branch}`)) return undefined

  const ahead = await outputOf($, ['rev-list', '--count', `${base}..HEAD`])
  return ahead === undefined ? undefined : { name: base, ahead: Number(ahead) }
}

export async function loadSnapshot($: EngineInterface): Promise<Snapshot> {
  const status = await git($, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all'])
  if (status.exitCode !== 0) return { state: 'no-repo' }

  const { branch, files } = parseStatus(status.stdout)
  const [withLines, lastCommit, base, pullRequest] = await Promise.all([
    withLineCounts($, files),
    outputOf($, ['log', '-1', '--format=%h %s']),
    baseOf($, branch.name),
    isWorkBranch(branch.name) ? pullRequestOf($, branch.name) : undefined,
  ])

  return { state: 'repo', branch: { ...branch, lastCommit, base, pullRequest }, files: withLines }
}

// Without a base (no remote, or its merge-base can't be found) the budget is what's uncommitted.
async function budgetBase($: EngineInterface): Promise<{ name: string; commit: string }> {
  const base = await baseRef($)
  const commit = base === undefined ? undefined : await outputOf($, ['merge-base', base, 'HEAD'])
  return base === undefined || commit === undefined ? { name: 'HEAD', commit: 'HEAD' } : { name: base, commit }
}

async function untrackedPaths($: EngineInterface): Promise<string[]> {
  const { exitCode, stdout } = await git($, ['ls-files', '--others', '--exclude-standard', '-z'])
  return exitCode === 0 ? stdout.split('\0').filter(Boolean) : []
}

/** Diffs the working tree against the merge-base, so committed and uncommitted changes count together. */
export async function loadBudget($: EngineInterface): Promise<Budget> {
  const base = await budgetBase($)
  const tracked = await trackedCounts($, base.commit)
  if (tracked === undefined) return { state: 'uncounted' }

  const untracked = await untrackedCountsOf($, (await untrackedPaths($)).filter(path => !isGenerated(path)))

  return { state: 'counted', lines: budgetLines(new Map([...tracked, ...untracked])), base: base.name }
}
