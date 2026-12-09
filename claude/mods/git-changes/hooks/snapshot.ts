import type { EngineInterface } from 'claude-code'

import type { BranchInfo, ChangedFile, LineCounts, Snapshot } from '../types'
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

async function trackedCounts($: EngineInterface): Promise<Map<string, LineCounts>> {
  const { exitCode, stdout } = await git($, ['diff', '--numstat', '-z', 'HEAD'])
  return exitCode === 0 ? parseNumstat(stdout) : new Map()
}

// `--no-index` exits 1 when the files differ, which they always do here.
async function untrackedCounts($: EngineInterface, path: string): Promise<LineCounts | undefined> {
  const { stdout } = await git($, ['diff', '--no-index', '--numstat', '--', '/dev/null', path])
  return parseSingleNumstat(stdout)
}

async function withLineCounts($: EngineInterface, files: ChangedFile[]): Promise<ChangedFile[]> {
  const tracked = await trackedCounts($)
  const untracked = files.filter(f => f.status === 'untracked').slice(0, MAX_UNTRACKED_COUNTED)
  const untrackedEntries = await Promise.all(
    untracked.map(async f => [f.path, await untrackedCounts($, f.path)] as const),
  )
  const counts = new Map([...tracked, ...untrackedEntries])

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
