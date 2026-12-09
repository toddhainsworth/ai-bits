import type { EngineInterface } from 'claude-code'

import type { FileDiff } from '../types'

export const PANE = 'git-changes'
const TITLE = 'Changes'
// The engine caps a docked pane at 45% of the terminal, so `diff` is a request, not a promise.
const COLUMNS = { list: 48, diff: 120 } as const

export function openPane($: EngineInterface, current: FileDiff) {
  return $.ui.open({ id: PANE, title: TITLE, columns: current.state === 'collapsed' ? COLUMNS.list : COLUMNS.diff })
}

// Resizing goes through `open`, so a pane the person closed must not be reopened by it.
export async function resizePane($: EngineInterface, current: FileDiff): Promise<void> {
  const panes = await $.ui.panes()
  if (panes.some(pane => pane.id === PANE)) await openPane($, current)
}
