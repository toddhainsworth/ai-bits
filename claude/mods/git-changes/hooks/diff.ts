import type { EngineInterface } from 'claude-code'

import type { ChangedFile, DiffLine, FileDiff } from '../types'
import { git } from './snapshot'

// Keeps a huge diff from blowing past the pane's text budget.
export const MAX_DIFF_LINES = 500

const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/
const BINARY = /^Binary files .* differ$/m

// Text refuses control characters, so tabs are expanded and the rest (a CRLF's \r) dropped.
const printable = (text: string): string => text.replaceAll('\t', '    ').replace(/[\u0000-\u001f\u007f]/g, '')

/** Parses one file's `git diff` output into numbered lines, skipping its file headers. */
export const parsePatch = (stdout: string): DiffLine[] => {
  const lines: DiffLine[] = []
  let oldLine = 0
  let newLine = 0

  for (const raw of stdout.split('\n')) {
    const header = HUNK_HEADER.exec(raw)
    if (header) {
      oldLine = Number(header[1])
      newLine = Number(header[2])
      lines.push({ kind: 'hunk', text: printable(raw) })
      continue
    }
    if (lines.length === 0) continue

    const text = printable(raw.slice(1))
    if (raw[0] === '+') lines.push({ kind: 'added', text, newLine: newLine++ })
    else if (raw[0] === '-') lines.push({ kind: 'removed', text, oldLine: oldLine++ })
    else if (raw[0] === ' ') lines.push({ kind: 'context', text, oldLine: oldLine++, newLine: newLine++ })
  }

  return lines
}

const diffArgs = (file: ChangedFile): string[] =>
  file.status === 'untracked'
    ? ['diff', '--no-index', '--no-color', '--no-ext-diff', '--', '/dev/null', file.path]
    : ['diff', '--no-color', '--no-ext-diff', 'HEAD', '--', file.path]

export async function loadFileDiff($: EngineInterface, file: ChangedFile): Promise<FileDiff> {
  const { path } = file
  const { exitCode, stdout } = await git($, diffArgs(file))

  // `--no-index` exits 1 when the files differ, which they always do here.
  if (exitCode > 1) return { state: 'unavailable', path }
  if (BINARY.test(stdout)) return { state: 'binary', path }

  const lines = parsePatch(stdout)
  return {
    state: 'ready',
    path,
    lines: lines.slice(0, MAX_DIFF_LINES),
    hidden: Math.max(0, lines.length - MAX_DIFF_LINES),
  }
}

export const expandedPath = (diff: FileDiff): string | undefined => (diff.state === 'collapsed' ? undefined : diff.path)
