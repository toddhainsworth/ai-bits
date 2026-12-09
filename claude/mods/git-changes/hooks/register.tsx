import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, UiKeyResult } from 'claude-code'

import type { BranchInfo, ChangedFile, FileDiff, FileStatus, PullRequest, Snapshot } from '../types'
import { expandedPath, loadFileDiff } from './diff'
import { DiffBlock } from './diff-view'
import { isWorkBranch, needsPush, totals } from './git'
import { steppedPath } from './navigation'
import { commitPrompt, prPrompt } from './prompts'
import { forgetPullRequests, touchesPullRequest } from './pull-request'
import { loadSnapshot } from './snapshot'
import type { Ui } from './ui'

const PANE = 'git-changes'
const TITLE = 'Changes'
const POLL_MS = 5_000
const REFRESH_AFTER = new Set(['Bash', 'Edit', 'Write', 'NotebookEdit'])
// The engine caps a docked pane at 45% of the terminal, so `diff` is a request, not a promise.
const COLUMNS = { list: 48, diff: 120 } as const
const COLLAPSED: FileDiff = { state: 'collapsed' }

const snapshot = atom({ plugin: 'git-changes', key: 'snapshot' } as const, { state: 'loading' }, {
  shape: 'snapshot-1',
})

const diff = atom({ plugin: 'git-changes', key: 'diff' } as const, COLLAPSED, { shape: 'diff-1' })

const STATUS_MARK: Record<FileStatus, { mark: string; color: string }> = {
  modified: { mark: 'M', color: 'warning' },
  added: { mark: 'A', color: 'success' },
  deleted: { mark: 'D', color: 'error' },
  renamed: { mark: 'R', color: 'suggestion' },
  typechange: { mark: 'T', color: 'warning' },
  conflicted: { mark: 'U', color: 'error' },
  untracked: { mark: '?', color: 'success' },
}

const openPane = ($: EngineInterface, current: FileDiff) =>
  $.ui.open({ id: PANE, title: TITLE, columns: current.state === 'collapsed' ? COLUMNS.list : COLUMNS.diff })

// Resizing goes through `open`, so a pane the person closed must not be reopened by it.
const resizePane = async ($: EngineInterface, current: FileDiff): Promise<void> => {
  const panes = await $.ui.panes()
  if (panes.some(pane => pane.id === PANE)) await openPane($, current)
}

const setDiff = async ($: EngineInterface, next: FileDiff): Promise<void> => {
  const wasExpanded = (await read($, diff)).state !== 'collapsed'
  await update($, diff, () => next)
  if (wasExpanded !== (next.state !== 'collapsed')) await resizePane($, next)
}

const fileAt = (view: Snapshot, path: string): ChangedFile | undefined =>
  view.state === 'repo' ? view.files.find(file => file.path === path) : undefined

// Another toggle may land while git runs; the load only stands if its file is still the one open.
const loadDiff = async ($: EngineInterface, file: ChangedFile, previous: FileDiff): Promise<void> => {
  const loaded = await loadFileDiff($, file)
  if (JSON.stringify(loaded) === JSON.stringify(previous)) return
  await update($, diff, latest => (expandedPath(latest) === file.path ? loaded : latest))
}

const toggleDiff = async ($: EngineInterface, path: string): Promise<void> => {
  const [view, current] = await Promise.all([read($, snapshot), read($, diff)])
  const file = fileAt(view, path)
  if (file === undefined || expandedPath(current) === path) return setDiff($, COLLAPSED)

  const loading: FileDiff = { state: 'loading', path }
  await setDiff($, loading)
  await loadDiff($, file, loading)
}

const refreshDiff = async ($: EngineInterface, view: Snapshot): Promise<void> => {
  const current = await read($, diff)
  const path = expandedPath(current)
  if (path === undefined) return

  const file = fileAt(view, path)
  if (file === undefined) return setDiff($, COLLAPSED)
  await loadDiff($, file, current)
}

let inFlight: Promise<void> | undefined
let lastSeen = ''
// The file row holding the pane's focus ring, which space acts on: `ui.key` doesn't say.
let focusedPath: string | undefined

const publishSnapshot = async ($: EngineInterface, next: Snapshot): Promise<void> => {
  const seen = JSON.stringify(next)
  if (seen === lastSeen) return
  lastSeen = seen
  await update($, snapshot, () => next)
}

const refresh = ($: EngineInterface): Promise<void> => {
  inFlight ??= loadSnapshot($)
    .then(async next => {
      await Promise.all([publishSnapshot($, next), refreshDiff($, next)])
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

const FILE_KEY_PREFIX = 'file:'

const fileKey = (path: string): string => `${FILE_KEY_PREFIX}${path}`

const pathOfKey = (key: string | undefined): string | undefined =>
  key?.startsWith(FILE_KEY_PREFIX) ? key.slice(FILE_KEY_PREFIX.length) : undefined

// Moves the focus ring to the neighbouring file row; with no files the key goes on to scroll the pane.
const stepFocus = async (
  $: EngineInterface,
  step: 1 | -1,
  passOn: () => Promise<UiKeyResult>,
): Promise<UiKeyResult> => {
  const view = await read($, snapshot)
  const paths = view.state === 'repo' ? view.files.map(file => file.path) : []
  const target = steppedPath(paths, focusedPath, step)
  if (target === undefined) return passOn()
  void $.ui.focus({ requestId: PANE, key: fileKey(target) })

  return {}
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

const FileEntry = (ui: Ui, file: ChangedFile, current: FileDiff, onToggle: () => Promise<unknown>) => {
  const { Box } = ui
  const isExpanded = current.state !== 'collapsed' && current.path === file.path

  return (
    <Box flexDirection="column">
      {FileRow(ui, file, onToggle)}
      {isExpanded && DiffBlock(ui, current)}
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
type Actions = {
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

const RepoView = (ui: Ui, view: RepoSnapshot, current: FileDiff, width: number, actions: Actions) => {
  const { Box, Text } = ui
  const hasChanges = view.files.length > 0

  return (
    <Box flexDirection="column">
      {BranchHeader(ui, view.branch)}
      {Divider(ui, width)}
      <Box flexDirection="column" overflowY="scroll">
        {!hasChanges && <Text dimColor>Working tree clean.</Text>}
        {view.files.map(file => FileEntry(ui, file, current, () => actions.onToggleDiff(file.path)))}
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
    const opened = await openPane($, await read($, diff))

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
    const [view, current] = await Promise.all([read($, snapshot), read($, diff)])

    if (view.state === 'loading') return <Text dimColor>Reading git…</Text>
    if (view.state === 'no-repo') return <Text dimColor>Not a git repository.</Text>

    const send = (text: string, button: string) => () =>
      $.prompt.submit({ text, asUser: true, consent: `Pressed the ${button} button in the Changes pane` })
    const actions: Actions = {
      onCommit: send(commitPrompt(view.branch.name), 'commit'),
      onPullRequest: send(prPrompt(view.branch.name, view.branch.base?.name ?? 'origin/main'), 'pull request'),
      onToggleDiff: path => toggleDiff($, path),
    }

    return RepoView(ui, view, current, e.props.bodyColumns, actions)
  })

  on('ui.focus', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    const result = await next(e)
    if (result.deny === undefined) focusedPath = pathOfKey(e.element)

    return result
  })

  on('ui.key', { component: 'Pane', requestId: PANE, key: 'space' }, ($, e, next) => {
    if (focusedPath === undefined) return next(e)
    // The key waits on this hook for at most 50ms, so git runs after it has answered.
    void toggleDiff($, focusedPath)

    return {}
  })

  on('ui.key', { component: 'Pane', requestId: PANE, key: 'down' }, ($, e, next) => stepFocus($, 1, () => next(e)))
  on('ui.key', { component: 'Pane', requestId: PANE, key: 'j' }, ($, e, next) => stepFocus($, 1, () => next(e)))
  on('ui.key', { component: 'Pane', requestId: PANE, key: 'up' }, ($, e, next) => stepFocus($, -1, () => next(e)))
  on('ui.key', { component: 'Pane', requestId: PANE, key: 'k' }, ($, e, next) => stepFocus($, -1, () => next(e)))
}
