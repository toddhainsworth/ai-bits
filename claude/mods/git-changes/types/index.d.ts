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

/** The branch's size against its PR base: committed, staged, unstaged and untracked changes together. */
export type BranchSize = { state: 'uncounted' } | { state: 'counted'; added: number; removed: number }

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

export type NumberedLine = Exclude<DiffLine, { kind: 'hunk' }>

/** The diff line a feedback input is open under; the line is kept so a refresh can't change what it refers to. */
export type FeedbackTarget = { state: 'closed' } | { state: 'open'; path: string; index: number; line: NumberedLine }

/** A comment left on a diff line, waiting to be pasted into the prompt. */
export type FeedbackEntry = { path: string; line: NumberedLine; comment: string }

declare module 'claude-code' {
  interface PluginState {
    'git-changes': {
      snapshot: Shaped<Snapshot>
      diff: Shaped<FileDiff>
      feedback: Shaped<FeedbackTarget>
      entries: Shaped<FeedbackEntry[]>
      branchSize: Shaped<BranchSize>
    }
  }
}
