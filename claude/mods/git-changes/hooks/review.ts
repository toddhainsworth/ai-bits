import { atom, read, update } from 'claude-code'
import type { EngineInterface, UiKeyResult } from 'claude-code'

import type { BranchSize, ChangedFile, FeedbackEntry, FeedbackTarget, FileDiff, Snapshot } from '../types'
import { expandedPath, loadFileDiff } from './diff'
import { appendedToDraft, feedbackBlock, relocatedTarget } from './feedback'
import { FEEDBACK_KEY, fileKey, lineKey, lineOfKey, pathOfKey, steppedKey, walkableKeys } from './navigation'
import { PANE, resizePane } from './pane'

// Every read and write of the mod's state lives in this file: the engine lists them from the atoms declared here.
const COLLAPSED: FileDiff = { state: 'collapsed' }
const NO_FEEDBACK: FeedbackTarget = { state: 'closed' }

const snapshot = atom({ plugin: 'git-changes', key: 'snapshot' } as const, { state: 'loading' }, {
  shape: 'snapshot-1',
})

const diff = atom({ plugin: 'git-changes', key: 'diff' } as const, COLLAPSED, { shape: 'diff-1' })

const feedback = atom({ plugin: 'git-changes', key: 'feedback' } as const, NO_FEEDBACK, {
  shape: 'feedback-1',
})

const NO_ENTRIES: FeedbackEntry[] = []

const entries = atom({ plugin: 'git-changes', key: 'entries' } as const, NO_ENTRIES, { shape: 'entries-1' })

const UNCOUNTED: BranchSize = { state: 'uncounted' }

const branchSizeAtom = atom({ plugin: 'git-changes', key: 'branchSize' } as const, UNCOUNTED, { shape: 'branch-size-1' })

export type Review = { view: Snapshot; diff: FileDiff; feedback: FeedbackTarget; entries: FeedbackEntry[] }

/** Everything the pane draws from; read while drawing, it redraws the pane when any of it changes. */
export async function readReview($: EngineInterface): Promise<Review> {
  const [view, current, open, pending] = await Promise.all([
    read($, snapshot),
    read($, diff),
    read($, feedback),
    read($, entries),
  ])
  return { view, diff: current, feedback: open, entries: pending }
}

// Writing redraws every reader, so a poll that found nothing new writes nothing.
const lastSeen = new Map<string, string>()

const isUnchanged = (key: string, value: unknown): boolean => {
  const seen = JSON.stringify(value)
  if (lastSeen.get(key) === seen) return true
  lastSeen.set(key, seen)
  return false
}

export async function publishSnapshot($: EngineInterface, next: Snapshot): Promise<void> {
  if (isUnchanged('snapshot', next)) return
  await update($, snapshot, () => next)
}

/** Read while drawing the band, so a new count redraws it. */
export function readBranchSize($: EngineInterface): Promise<BranchSize> {
  return read($, branchSizeAtom)
}

export async function publishBranchSize($: EngineInterface, next: BranchSize): Promise<void> {
  if (isUnchanged('branchSize', next)) return
  await update($, branchSizeAtom, () => next)
}

// The element holding the pane's focus ring, which the keys act on: `ui.key` doesn't say.
let focusedKey: string | undefined

/**
 * Records where the ring landed. The person moving it off the feedback input (Tab, a click) cancels the input, which
 * has no cancel of its own; the mod's own moves don't, so focusing the input can't close it.
 */
export async function trackFocus($: EngineInterface, key: string | undefined, isPersonsMove: boolean): Promise<void> {
  focusedKey = key
  if (key === FEEDBACK_KEY || !isPersonsMove) return
  if ((await read($, feedback)).state === 'open') await update($, feedback, () => NO_FEEDBACK)
}

const isOnFileOrLine = (): boolean => pathOfKey(focusedKey) !== undefined || lineOfKey(focusedKey) !== undefined

// The tracked focus can lag the ring, so an open input is what says keys are being typed into it.
async function isTypingFeedback($: EngineInterface): Promise<boolean> {
  return focusedKey === FEEDBACK_KEY || (await read($, feedback)).state === 'open'
}

// Moving the ring is a convenience: where it can't move (the pane lost the keyboard), what the key did still stands.
async function focusOn($: EngineInterface, key: string): Promise<void> {
  await $.ui.focus({ requestId: PANE, key }).catch(() => undefined)
}

// A feedback input only makes sense under the diff it was opened in.
async function setDiff($: EngineInterface, next: FileDiff): Promise<void> {
  const wasExpanded = (await read($, diff)).state !== 'collapsed'
  await update($, diff, () => next)
  await update($, feedback, open => (open.state === 'open' && open.path === expandedPath(next) ? open : NO_FEEDBACK))
  if (wasExpanded !== (next.state !== 'collapsed')) await resizePane($, next)
}

const fileAt = (view: Snapshot, path: string): ChangedFile | undefined =>
  view.state === 'repo' ? view.files.find(file => file.path === path) : undefined

// Another toggle may land while git runs; the load only stands if its file is still the one open.
async function loadDiff($: EngineInterface, file: ChangedFile, previous: FileDiff): Promise<void> {
  const loaded = await loadFileDiff($, file)
  if (JSON.stringify(loaded) === JSON.stringify(previous)) return
  await update($, diff, latest => (expandedPath(latest) === file.path ? loaded : latest))
  // The lines may have moved under an open input: keep it on its line, or close it if the line is gone.
  await update($, feedback, open => (open.state === 'open' && open.path === file.path ? relocatedTarget(open, loaded) : open))
}

export async function toggleDiff($: EngineInterface, path: string): Promise<void> {
  const [view, current] = await Promise.all([read($, snapshot), read($, diff)])
  const file = fileAt(view, path)
  if (file === undefined || expandedPath(current) === path) return setDiff($, COLLAPSED)

  const loading: FileDiff = { state: 'loading', path }
  await setDiff($, loading)
  await loadDiff($, file, loading)
}

/** Space on a file row or diff line toggles the diff; anywhere else, or typing feedback, the key goes on. */
export async function toggleFocusedDiffKey(
  $: EngineInterface,
  passOn: () => Promise<UiKeyResult>,
): Promise<UiKeyResult> {
  if (!isOnFileOrLine() || (await isTypingFeedback($))) return passOn()
  void toggleFocusedDiff($)

  return {}
}

/** A file row toggles its diff; a diff line closes the diff it is in and returns to its file. */
async function toggleFocusedDiff($: EngineInterface): Promise<void> {
  const path = pathOfKey(focusedKey)
  if (path !== undefined) return toggleDiff($, path)

  const openPath = expandedPath(await read($, diff))
  if (openPath === undefined) return
  await toggleDiff($, openPath)
  await focusOn($, fileKey(openPath))
}

export async function refreshDiff($: EngineInterface, view: Snapshot): Promise<void> {
  const current = await read($, diff)
  const path = expandedPath(current)
  if (path === undefined) return

  const file = fileAt(view, path)
  if (file === undefined) return setDiff($, COLLAPSED)
  await loadDiff($, file, current)
}

/** j/k and the arrows: the neighbouring file row or open diff line; with none, the key goes on. */
export async function stepFocus(
  $: EngineInterface,
  step: 1 | -1,
  passOn: () => Promise<UiKeyResult>,
): Promise<UiKeyResult> {
  if (await isTypingFeedback($)) return passOn()

  const [view, current] = await Promise.all([read($, snapshot), read($, diff)])
  const keys = view.state === 'repo' ? walkableKeys(view.files, current) : []
  const target = steppedKey(keys, focusedKey, step)
  if (target === undefined) return passOn()
  void focusOn($, target)

  return {}
}

export async function openFeedback($: EngineInterface, index: number): Promise<void> {
  const current = await read($, diff)
  const line = current.state === 'ready' ? current.lines[index] : undefined
  if (current.state !== 'ready' || line === undefined || line.kind === 'hunk') return

  const target: FeedbackTarget = { state: 'open', path: current.path, index, line }
  await update($, feedback, () => target)
  await focusOn($, FEEDBACK_KEY)
}

/** F on a diff line opens feedback on it; anywhere else the key goes on. */
export async function openFocusedFeedback(
  $: EngineInterface,
  passOn: () => Promise<UiKeyResult>,
): Promise<UiKeyResult> {
  const index = lineOfKey(focusedKey)
  if (index === undefined || (await isTypingFeedback($))) return passOn()
  void openFeedback($, index)

  return {}
}

/** Enter in the feedback input: a comment joins the pending list, an empty one just closes the input. */
export async function submitFeedback($: EngineInterface, comment: string): Promise<void> {
  const target = await read($, feedback)
  if (target.state !== 'open') return

  await update($, feedback, () => NO_FEEDBACK)
  if (comment.trim() !== '') {
    const entry: FeedbackEntry = { path: target.path, line: target.line, comment: comment.trim() }
    await update($, entries, list => [...list, entry])
  }
  await focusOn($, lineKey(target.index))
}

/** Appends every pending entry to the prompt draft and empties the list; a refused paste keeps them. */
export async function pasteFeedback($: EngineInterface): Promise<void> {
  const pending = await read($, entries)
  if (pending.length === 0) return

  const box = await $.prompt.read()
  const filled = await $.prompt.fill({ text: appendedToDraft(box.text, feedbackBlock(pending)), mode: 'append' })
  if (!filled.isFilled) {
    $.ui.toast(`Couldn't paste feedback into the prompt${filled.refusal ? ` (${filled.refusal})` : ''}; it's still in the pane.`)
    return
  }

  // Only what was pasted leaves: an entry added while the prompt was being filled stays.
  await update($, entries, list => list.slice(pending.length))
}

export async function clearFeedback($: EngineInterface): Promise<void> {
  await update($, entries, () => NO_ENTRIES)
}
