import type { BranchInfo, ChangedFile, FileStatus, LineCounts } from '../types'

export type StatusResult = { branch: BranchInfo; files: ChangedFile[] }

const WORK_BRANCH = /^(feature|fix|hotfix|epic)\//

export const isWorkBranch = (branch: string): boolean => WORK_BRANCH.test(branch)

export const needsPush = (branch: BranchInfo): boolean => branch.upstream === undefined || (branch.ahead ?? 0) > 0

// Porcelain v2 puts the path after a fixed number of space-separated fields;
// the path itself may contain spaces.
const PATH_FIELD = { '1': 8, '2': 9, u: 10 } as const

const afterFields = (line: string, count: number): string => {
  let at = 0
  for (let i = 0; i < count; i++) at = line.indexOf(' ', at) + 1
  return line.slice(at)
}

const statusOf = (xy: string): FileStatus => {
  if (xy.includes('D')) return 'deleted'
  if (xy.includes('R')) return 'renamed'
  if (xy.includes('A')) return 'added'
  if (xy.includes('T')) return 'typechange'
  return 'modified'
}

const applyHeader = (branch: BranchInfo, line: string): BranchInfo => {
  const [key, ...rest] = line.slice(2).split(' ')
  const value = rest.join(' ')
  if (key === 'branch.head') return { ...branch, name: value }
  if (key === 'branch.upstream') return { ...branch, upstream: value }
  if (key !== 'branch.ab') return branch

  const [ahead, behind] = rest.map(n => Math.abs(Number(n)))
  return { ...branch, ahead, behind }
}

/** Parses `git status --porcelain=v2 --branch -z`. */
export const parseStatus = (stdout: string): StatusResult => {
  const tokens = stdout.split('\0').filter(Boolean)
  let branch: BranchInfo = { name: '(unknown)' }
  const files: ChangedFile[] = []

  for (let i = 0; i < tokens.length; i++) {
    const line = tokens[i] ?? ''
    const kind = line[0]
    const xy = line.slice(2, 4)

    if (line.startsWith('# ')) branch = applyHeader(branch, line)
    else if (kind === '?') files.push({ path: line.slice(2), status: 'untracked' })
    else if (kind === 'u') files.push({ path: afterFields(line, PATH_FIELD.u), status: 'conflicted' })
    else if (kind === '1') files.push({ path: afterFields(line, PATH_FIELD['1']), status: statusOf(xy) })
    else if (kind === '2') {
      files.push({ path: afterFields(line, PATH_FIELD['2']), status: 'renamed' })
      i++ // the original path follows as its own token
    }
  }

  return { branch, files }
}

const countsOf = (added: string, removed: string): LineCounts =>
  added === '-' ? 'binary' : { added: Number(added), removed: Number(removed) }

/** Parses `git diff --numstat -z`, keyed by the file's current path. */
export const parseNumstat = (stdout: string): Map<string, LineCounts> => {
  const tokens = stdout.split('\0')
  const counts = new Map<string, LineCounts>()

  for (let i = 0; i < tokens.length; i++) {
    const [added, removed, path] = (tokens[i] ?? '').split('\t')
    if (added === undefined || removed === undefined || path === undefined) continue

    // A rename leaves the path empty, then gives the old and new paths as tokens.
    const key = path === '' ? tokens[i + 2] : path
    if (path === '') i += 2
    if (key) counts.set(key, countsOf(added, removed))
  }

  return counts
}

/** The first two fields of a single `--numstat` line, whatever its path says. */
export const parseSingleNumstat = (stdout: string): LineCounts | undefined => {
  const [added, removed] = stdout.split('\t')
  if (added === undefined || removed === undefined) return undefined
  return countsOf(added, removed)
}

export const totals = (files: ChangedFile[]): { added: number; removed: number } =>
  files.reduce(
    (sum, { lines }) =>
      lines === undefined || lines === 'binary'
        ? sum
        : { added: sum.added + lines.added, removed: sum.removed + lines.removed },
    { added: 0, removed: 0 },
  )

/** Parses `git grep -c -z`: each file's line count, as lines added. */
export const parseGrepCounts = (stdout: string): Map<string, LineCounts> => {
  const counts = new Map<string, LineCounts>()
  for (const line of stdout.split('\n')) {
    const [path, count] = line.split('\0')
    if (!path || count === undefined) continue
    counts.set(path, { added: Number(count), removed: 0 })
  }

  return counts
}
