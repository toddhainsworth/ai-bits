import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { BranchInfo, ChangedFile, FileStatus, PullRequest, Snapshot } from '../types'
import { isWorkBranch, needsPush, totals } from './git'
import { commitPrompt, prPrompt } from './prompts'
import { forgetPullRequests, touchesPullRequest } from './pull-request'
import { loadSnapshot } from './snapshot'

const PANE = 'git-changes'
const TITLE = 'Changes'
const POLL_MS = 5_000
const REFRESH_AFTER = new Set(['Bash', 'Edit', 'Write', 'NotebookEdit'])

const snapshot = atom({ plugin: 'git-changes', key: 'snapshot' } as const, { state: 'loading' }, {
  shape: 'snapshot-1',
})

const STATUS_MARK: Record<FileStatus, { mark: string; color: string }> = {
  modified: { mark: 'M', color: 'warning' },
  added: { mark: 'A', color: 'success' },
  deleted: { mark: 'D', color: 'error' },
  renamed: { mark: 'R', color: 'suggestion' },
  typechange: { mark: 'T', color: 'warning' },
  conflicted: { mark: 'U', color: 'error' },
  untracked: { mark: '?', color: 'success' },
}

let inFlight: Promise<void> | undefined
let lastSeen = ''

const refresh = ($: EngineInterface): Promise<void> => {
  inFlight ??= loadSnapshot($)
    .then(async next => {
      const seen = JSON.stringify(next)
      if (seen === lastSeen) return
      lastSeen = seen
      await update($, snapshot, () => next)
    })
    .finally(() => {
      inFlight = undefined
    })

  return inFlight
}

// Unset until the pane is first opened, so git isn't polled for a pane nobody has asked for.
let requestRefresh: (() => void) | undefined

const startPolling = ($: EngineInterface): void => {
  if (requestRefresh) return
  requestRefresh = () => void refresh($)
  $.clock.every(POLL_MS, requestRefresh)
}

type Ui = ReturnType<EngineInterface['ui']['resolve']>

const trackingLine = (branch: BranchInfo): string | undefined => {
  if (branch.upstream === undefined) return 'no upstream'
  return `↑${branch.ahead ?? 0} ↓${branch.behind ?? 0} vs ${branch.upstream}`
}

const PR_STATE: Record<PullRequest['state'], { label: string; color: string }> = {
  OPEN: { label: 'open', color: 'success' },
  MERGED: { label: 'merged', color: 'merged' },
  CLOSED: { label: 'closed', color: 'error' },
}

const PullRequestLine = ({ Link, Text }: Ui, pr: PullRequest) => {
  const { label, color } = PR_STATE[pr.state]
  const isOpenDraft = pr.state === 'OPEN' && pr.isDraft

  return (
    <Text wrap="truncate-end">
      <Link href={pr.url}>PR #{pr.number}</Link>{' '}
      <Text color={isOpenDraft ? undefined : color} dimColor={isOpenDraft}>
        {isOpenDraft ? 'draft' : label}
      </Text>
    </Text>
  )
}

const BranchHeader = (ui: Ui, branch: BranchInfo) => {
  const { Box, Text } = ui

  return (
    <Box flexDirection="column">
      <Text bold color="claude" wrap="truncate-end">{branch.name}</Text>
      <Text dimColor wrap="truncate-end">{trackingLine(branch)}</Text>
      {branch.base && (
        <Text dimColor wrap="truncate-end">
          {branch.base.ahead} commit{branch.base.ahead === 1 ? '' : 's'} ahead of {branch.base.name}
        </Text>
      )}
      {branch.pullRequest && PullRequestLine(ui, branch.pullRequest)}
      {branch.lastCommit && <Text dimColor wrap="truncate-end">last: {branch.lastCommit}</Text>}
    </Box>
  )
}

const LineCountText = ({ Text }: Ui, file: ChangedFile) => {
  if (file.lines === 'binary') return <Text dimColor>bin</Text>
  if (file.lines === undefined) return <Text dimColor>{file.status === 'untracked' ? 'new' : ''}</Text>

  return (
    <Text>
      <Text color="diffAdded">+{file.lines.added}</Text> <Text color="diffRemoved">−{file.lines.removed}</Text>
    </Text>
  )
}

const FileRow = (ui: Ui, file: ChangedFile) => {
  const { Box, Text } = ui
  const { mark, color } = STATUS_MARK[file.status]

  return (
    <Box flexDirection="row" gap={1}>
      <Text color={color}>{mark}</Text>
      <Box flexGrow={1} flexShrink={1}>
        <Text wrap="truncate-start">{file.path}</Text>
      </Box>
      {LineCountText(ui, file)}
    </Box>
  )
}

const Summary = (ui: Ui, files: ChangedFile[]) => {
  const { Text } = ui
  const { added, removed } = totals(files)

  return (
    <Text>
      {files.length} file{files.length === 1 ? '' : 's'}  <Text color="diffAdded">+{added}</Text>{' '}
      <Text color="diffRemoved">−{removed}</Text>
    </Text>
  )
}

const Divider = ({ Text }: Ui, width: number) => <Text dimColor>{'─'.repeat(Math.max(1, width))}</Text>

type RepoSnapshot = Extract<Snapshot, { state: 'repo' }>
type Actions = { onCommit: () => Promise<unknown>; onPullRequest: () => Promise<unknown> }

// A closed (unmerged) PR can be replaced; an open or merged one can't.
const canOpenPullRequest = ({ branch }: RepoSnapshot): boolean =>
  isWorkBranch(branch.name) &&
  (branch.base?.ahead ?? 0) > 0 &&
  (branch.pullRequest === undefined || branch.pullRequest.state === 'CLOSED')

const CommitButton = ({ Button }: Ui, branch: string, onPress: () => Promise<unknown>) => (
  <Button key="commit" hotkey="c" variant="primary" onPress={onPress}>
    {isWorkBranch(branch) ? 'Commit' : 'Branch & commit'}
  </Button>
)

const PullRequestButton = ({ Button }: Ui, branch: BranchInfo, onPress: () => Promise<unknown>) => (
  <Button key="pull-request" hotkey="p" variant="secondary" onPress={onPress}>
    {needsPush(branch) ? 'Push & open PR' : 'Open PR'}
  </Button>
)

const RepoView = (ui: Ui, view: RepoSnapshot, width: number, actions: Actions) => {
  const { Box, Text } = ui
  const hasChanges = view.files.length > 0

  return (
    <Box flexDirection="column">
      {BranchHeader(ui, view.branch)}
      {Divider(ui, width)}
      <Box flexDirection="column" overflowY="scroll">
        {!hasChanges && <Text dimColor>Working tree clean.</Text>}
        {view.files.map(file => FileRow(ui, file))}
      </Box>
      {hasChanges && Divider(ui, width)}
      {hasChanges && Summary(ui, view.files)}
      <Box flexDirection="row" gap={1}>
        {hasChanges && CommitButton(ui, view.branch.name, actions.onCommit)}
        {canOpenPullRequest(view) && PullRequestButton(ui, view.branch, actions.onPullRequest)}
      </Box>
    </Box>
  )
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'changes', description: 'Show git changes and branch details in a pane' })

    return next(e)
  })

  on('command.run', { command: 'changes' }, async $ => {
    startPolling($)
    requestRefresh?.()
    const opened = await $.ui.open({ id: PANE, title: TITLE, columns: 48 })

    return { text: opened.isPlaced ? 'Changes pane opened.' : `Changes pane waiting: ${opened.reason}` }
  })

  on('tool.call', async ($, e, next) => {
    const result = await next(e)
    if (e.tool === 'Bash' && touchesPullRequest(e.command)) forgetPullRequests()
    if (REFRESH_AFTER.has(e.tool)) requestRefresh?.()

    return result
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const { Text } = ui
    const view = await read($, snapshot)

    if (view.state === 'loading') return <Text dimColor>Reading git…</Text>
    if (view.state === 'no-repo') return <Text dimColor>Not a git repository.</Text>

    const send = (text: string, button: string) => () =>
      $.prompt.submit({ text, asUser: true, consent: `Pressed the ${button} button in the Changes pane` })
    const actions: Actions = {
      onCommit: send(commitPrompt(view.branch.name), 'commit'),
      onPullRequest: send(prPrompt(view.branch.name, view.branch.base?.name ?? 'origin/main'), 'pull request'),
    }

    return RepoView(ui, view, e.props.bodyColumns, actions)
  })
}
