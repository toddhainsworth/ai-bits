import type { FeedbackEntry, NumberedLine } from '../types'

// Enough of the line for Claude to find it again after edits shift the numbers.
const MAX_QUOTED = 80

const quoted = (code: string): string => {
  const trimmed = code.trim()
  const short = trimmed.length > MAX_QUOTED ? `${trimmed.slice(0, MAX_QUOTED - 1)}…` : trimmed
  return short.includes('`') ? `\`\` ${short} \`\`` : `\`${short}\``
}

export const lineReference = (line: NumberedLine): string =>
  line.kind === 'removed' ? `removed line ${line.oldLine}` : `line ${line.newLine}`

export const feedbackText = (path: string, line: NumberedLine, comment: string): string => {
  const quote = line.text.trim() === '' ? '' : ` (${quoted(line.text)})`
  return `Feedback for \`${path}\` ${lineReference(line)}${quote}: ${comment.trim()}`
}

/** What to append to the prompt draft so each piece of feedback starts on its own line. */
export const appendedToDraft = (draft: string, feedback: string): string =>
  draft === '' || draft.endsWith('\n') ? feedback : `\n${feedback}`

/** The pending entries as prompt text, one line each in the order they were left. */
export const feedbackBlock = (entries: readonly FeedbackEntry[]): string =>
  entries.map(entry => feedbackText(entry.path, entry.line, entry.comment)).join('\n')

const sameLine = (a: NumberedLine, b: NumberedLine): boolean =>
  a.kind === b.kind && a.text === b.text && lineReference(a) === lineReference(b)

export const hasFeedback = (entries: readonly FeedbackEntry[], path: string, line: NumberedLine): boolean =>
  entries.some(entry => entry.path === path && sameLine(entry.line, line))
