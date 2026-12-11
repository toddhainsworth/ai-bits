import type { EngineInterface, Register } from 'claude-code'

import type { BranchInfo, ChangedFile, FileStatus, PullRequest, Snapshot } from '../types'
import { BranchSizeBand } from './branch-size-view'
import { DiffBlock, type DiffHandlers } from './diff-view'
import { FeedbackSection, type FeedbackActions } from './feedback-view'
import { isWorkBranch, needsPush, totals } from './git'
import { fileKey } from './navigation'
import { openPane } from './pane'
import { commitPrompt, prPrompt } from './prompts'
import { forgetPullRequests, touchesPullRequest } from './pull-request'
import {
  clearFeedback,
  openFeedback,
  openFocusedFeedback,
  pasteFeedback,
  publishBranchSize,
  publishSnapshot,
  readBranchSize,
  readReview,
  refreshDiff,
  type Review,
  stepFocus,
  submitFeedback,
  toggleDiff,
  toggleFocusedDiffKey,
  trackFocus,
} from './review'
import { loadBranchSize, loadSnapshot } from './snapshot'
import type { Ui } from './ui'

// Spelled out rather than imported from pane.ts: the engine reads hook matchers from this file's own consts.
const PANE = 'git-changes'
const POLL_MS = 5_000
const REFRESH_AFTER = new Set(['Bash', 'Edit', 'Write', 'NotebookEdit'])

const STATUS_MARK: Record<FileStatus, { mark: string; color: string }> = {
  modified: { mark: 'M', color: 'warning' },
  added: { mark: 'A', color: 'success' },
  deleted: { mark: 'D', color: 'error' },
  renamed: { mark: 'R', color: 'suggestion' },
  typechange: { mark: 'T', color: 'warning' },
  conflicted: { mark: 'U', color: 'error' },
  untracked: { mark: '?', color: 'success' },
}

type Run = { running: Promise<void>; isStale: boolean }

const runs = new Map<string, Run>()

async function runUntilFresh(run: Run, load: () => Promise<void>): Promise<void> {
  do {
    run.isStale = false
    await load()
  } while (run.isStale)
}

// A refresh asked for while one runs joins it, and marks it stale: what it read may predate the change that asked,
// so it loads once more before settling.
function coalesced(key: string, load: () => Promise<void>): Promise<void> {
  const current = runs.get(key)
  if (current) {
    current.isStale = true
    return current.running
  }

  const run: Run = { running: Promise.resolve(), isStale: false }
  run.running = runUntilFresh(run, load).finally(() => runs.delete(key))
  runs.set(key, run)
  return run.running
}

// Set from the `showDiffBand` option each time the module loads; off, the band runs no git at all.
let isBandShown = true

// Never rejects: a refresh that fails leaves the last count showing, and the next trigger tries again.
async function refreshBranchSize($: EngineInterface): Promise<void> {
  if (!isBandShown) return

  await coalesced('branchSize', async () => {
    const next = await loadBranchSize($)
    if (next !== undefined) await publishBranchSize($, next)
  }).catch((error: unknown) => $.ui.log(`git-changes: diff band refresh failed: ${String(error)}`, { to: 'debug' }))
}

function refresh($: EngineInterface): Promise<void> {
  void refreshBranchSize($)

  return coalesced('snapshot', async () => {
    const next = await loadSnapshot($)
    await Promise.all([publishSnapshot($, next), refreshDiff($, next)])
  })
}

// Unset until the pane is first opened, so git isn't polled for a pane nobody has asked for.
let requestRefresh: (() => void) | undefined

const startPolling = ($: EngineInterface): void => {
  if (requestRefresh) return
  requestRefresh = () =>
    void refresh($).catch((error: unknown) => $.ui.log(`git-changes: refresh failed: ${String(error)}`, { to: 'debug' }))
  $.clock.every(POLL_MS, requestRefresh)
}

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

// A focusable card, so Tab walks the files and Enter (or space, via `ui.key`) toggles its diff.
const FileRow = (ui: Ui, file: ChangedFile, onToggle: () => Promise<unknown>) => {
  const { Box, Button, Text } = ui
  const { mark, color } = STATUS_MARK[file.status]

  return (
    <Button key={fileKey(file.path)} label={file.path} plain onPress={onToggle}>
      <Box flexDirection="row" gap={1}>
        <Text color={color}>{mark}</Text>
        <Box flexGrow={1} flexShrink={1}>
          <Text wrap="truncate-start">{file.path}</Text>
        </Box>
        {LineCountText(ui, file)}
      </Box>
    </Button>
  )
}

const FileEntry = (ui: Ui, file: ChangedFile, review: Review, actions: Actions) => {
  const { Box } = ui
  const { diff: current } = review
  const isExpanded = current.state !== 'collapsed' && current.path === file.path

  return (
    <Box flexDirection="column">
      {FileRow(ui, file, () => actions.onToggleDiff(file.path))}
      {isExpanded && DiffBlock(ui, current, { target: review.feedback, entries: review.entries }, actions)}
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
type Actions = DiffHandlers & FeedbackActions & {
  onCommit: () => Promise<unknown>
  onPullRequest: () => Promise<unknown>
  onToggleDiff: (path: string) => Promise<unknown>
}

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

const RepoView = (ui: Ui, view: RepoSnapshot, review: Review, width: number, actions: Actions) => {
  const { Box, Text } = ui
  const hasChanges = view.files.length > 0

  return (
    <Box flexDirection="column">
      {BranchHeader(ui, view.branch)}
      {Divider(ui, width)}
      <Box flexDirection="column" overflowY="scroll">
        {!hasChanges && <Text dimColor>Working tree clean.</Text>}
        {view.files.map(file => FileEntry(ui, file, review, actions))}
      </Box>
      {review.entries.length > 0 && Divider(ui, width)}
      {FeedbackSection(ui, review.entries, actions)}
      {hasChanges && Divider(ui, width)}
      {hasChanges && Summary(ui, view.files)}
      <Box flexDirection="row" gap={1}>
        {hasChanges && CommitButton(ui, view.branch.name, actions.onCommit)}
        {canOpenPullRequest(view) && PullRequestButton(ui, view.branch, actions.onPullRequest)}
      </Box>
    </Box>
  )
}

export const register: Register = (on, options) => {
  isBandShown = options.showDiffBand !== false

  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'changes', description: 'Show git changes and branch details in a pane' })
    void refreshBranchSize($)

    return next(e)
  })

  // Catches edits made outside the session, between turns.
  on('prompt.submit', ($, e, next) => {
    void refreshBranchSize($)

    return next(e)
  })

  on('command.run', { command: 'changes' }, async $ => {
    startPolling($)
    requestRefresh?.()
    const opened = await openPane($, (await readReview($)).diff)

    return { text: opened.isPlaced ? 'Changes pane opened.' : `Changes pane waiting: ${opened.reason}` }
  })

  on('tool.call', async ($, e, next) => {
    const result = await next(e)
    if (e.tool === 'Bash' && touchesPullRequest(e.command)) forgetPullRequests()
    if (REFRESH_AFTER.has(e.tool)) {
      requestRefresh?.()
      void refreshBranchSize($)
    }

    return result
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const { Text } = ui
    const review = await readReview($)
    const { view } = review

    if (view.state === 'loading') return <Text dimColor>Reading git…</Text>
    if (view.state === 'no-repo') return <Text dimColor>Not a git repository.</Text>

    const send = (text: string, button: string) => () =>
      $.prompt.submit({ text, asUser: true, consent: `Pressed the ${button} button in the Changes pane` })
    const actions: Actions = {
      onCommit: send(commitPrompt(view.branch.name), 'commit'),
      onPullRequest: send(prPrompt(view.branch.name, view.branch.base?.name ?? 'origin/main'), 'pull request'),
      onToggleDiff: path => toggleDiff($, path),
      onLinePress: index => openFeedback($, index),
      onFeedbackSubmit: comment => submitFeedback($, comment),
      onPasteFeedback: () => pasteFeedback($),
      onClearFeedback: () => clearFeedback($),
    }

    return RepoView(ui, view, review, e.props.bodyColumns, actions)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (!isBandShown || e.props.hasSurvey) return next(e)

    const size = await readBranchSize($)
    if (size.state !== 'counted' || size.added + size.removed === 0) return next(e)

    return BranchSizeBand($.ui.resolve(e), size)
  })

  on('ui.focus', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    const result = await next(e)
    if (result.deny === undefined) await trackFocus($, e.element, e.origin.kind === 'person')

    return result
  })

  // These keys wait on their hook for at most 50ms, so git and the focus move run after it has answered.
  on('ui.key', { component: 'Pane', requestId: PANE, key: 'space' }, ($, e, next) => toggleFocusedDiffKey($, () => next(e)))

  on('ui.key', { component: 'Pane', requestId: PANE, key: 'f' }, ($, e, next) => openFocusedFeedback($, () => next(e)))

  on('ui.key', { component: 'Pane', requestId: PANE, key: 'F' }, ($, e, next) => openFocusedFeedback($, () => next(e)))

  on('ui.key', { component: 'Pane', requestId: PANE, key: 'down' }, ($, e, next) => stepFocus($, 1, () => next(e)))
  on('ui.key', { component: 'Pane', requestId: PANE, key: 'j' }, ($, e, next) => stepFocus($, 1, () => next(e)))
  on('ui.key', { component: 'Pane', requestId: PANE, key: 'up' }, ($, e, next) => stepFocus($, -1, () => next(e)))
  on('ui.key', { component: 'Pane', requestId: PANE, key: 'k' }, ($, e, next) => stepFocus($, -1, () => next(e)))
}
