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

declare module 'claude-code' {
  interface PluginState {
    'git-changes': { snapshot: Shaped<Snapshot> }
  }
}
