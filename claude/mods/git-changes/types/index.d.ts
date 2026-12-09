export type FileStatus =
  | 'modified'
  | 'added'
  | 'deleted'
  | 'renamed'
  | 'typechange'
  | 'conflicted'
  | 'untracked'

export type LineCounts = { added: number; removed: number } | 'binary'

export type ChangedFile = {
  path: string
  status: FileStatus
  lines?: LineCounts
}

export type PullRequest = {
  number: number
  url: string
  state: 'OPEN' | 'MERGED' | 'CLOSED'
  isDraft: boolean
}

export type BranchInfo = {
  name: string
  upstream?: string
  ahead?: number
  behind?: number
  lastCommit?: string
  base?: { name: string; ahead: number }
  pullRequest?: PullRequest
}

export type Snapshot =
  | { state: 'loading' }
  | { state: 'no-repo' }
  | { state: 'repo'; branch: BranchInfo; files: ChangedFile[] }

export type DiffLine =
  | { kind: 'hunk'; text: string }
  | { kind: 'added'; text: string; newLine: number }
  | { kind: 'removed'; text: string; oldLine: number }
  | { kind: 'context'; text: string; oldLine: number; newLine: number }

export type FileDiff =
  | { state: 'collapsed' }
  | { state: 'loading'; path: string }
  | { state: 'binary'; path: string }
  | { state: 'unavailable'; path: string }
  | { state: 'ready'; path: string; lines: DiffLine[]; hidden: number }

declare module 'claude-code' {
  interface PluginState {
    'git-changes': { snapshot: Shaped<Snapshot>; diff: Shaped<FileDiff> }
  }
}
