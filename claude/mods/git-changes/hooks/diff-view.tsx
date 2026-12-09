import type { DiffLine, FeedbackEntry, FeedbackTarget, FileDiff, NumberedLine } from '../types'
import { hasFeedback, lineReference } from './feedback'
import { FEEDBACK_KEY, lineKey } from './navigation'
import type { Ui } from './ui'

/** What the diff shows of the feedback: the input that may be open, and the comments waiting to be pasted. */
export type DiffFeedback = { target: FeedbackTarget; entries: readonly FeedbackEntry[] }

export type DiffHandlers = {
  onLinePress: (index: number) => Promise<unknown>
  onFeedbackSubmit: (comment: string) => Promise<unknown>
}

const ROW_STYLE: Record<NumberedLine['kind'], { marker: string; backgroundColor?: string }> = {
  added: { marker: '+', backgroundColor: 'diffAdded' },
  removed: { marker: '-', backgroundColor: 'diffRemoved' },
  context: { marker: ' ' },
}

const NOTICE: Record<Exclude<FileDiff['state'], 'ready' | 'collapsed'>, string> = {
  loading: 'Loading diff…',
  binary: 'Binary file.',
  unavailable: "Couldn't read the diff.",
}

// A removed line has no number in the new file, so it shows its old one.
const lineNumberOf = (line: NumberedLine): number => (line.kind === 'removed' ? line.oldLine : line.newLine)

const gutterWidth = (lines: DiffLine[]): number =>
  Math.max(1, ...lines.map(line => (line.kind === 'hunk' ? 0 : String(lineNumberOf(line)).length)))

type RowContext = { width: number; path: string; feedback: DiffFeedback; handlers: DiffHandlers }

// A focusable card, so j/k can land on it and F or Enter can open feedback on it.
const LineRow = ({ Box, Button, Text }: Ui, line: NumberedLine, index: number, context: RowContext) => {
  const { marker, backgroundColor } = ROW_STYLE[line.kind]
  const isCommented = hasFeedback(context.feedback.entries, context.path, line)

  return (
    <Button key={lineKey(index)} label={lineReference(line)} plain onPress={() => context.handlers.onLinePress(index)}>
      <Box flexDirection="row" backgroundColor={backgroundColor}>
        <Text color="suggestion">{isCommented ? '●' : ' '}</Text>
        <Text dimColor>{String(lineNumberOf(line)).padStart(context.width)} </Text>
        <Text>{marker} </Text>
        <Box flexGrow={1} flexShrink={1}>
          <Text>{line.text}</Text>
        </Box>
      </Box>
    </Button>
  )
}

const FeedbackInput = ({ Box, Input, Text }: Ui, line: NumberedLine, handlers: DiffHandlers) => (
  <Box flexDirection="row" gap={1}>
    <Text color="suggestion">↳</Text>
    <Box flexGrow={1} flexShrink={1}>
      <Input
        key={FEEDBACK_KEY}
        placeholder={`Feedback on ${lineReference(line)} (empty to cancel)`}
        submitLabel="add"
        onSubmit={comment => void handlers.onFeedbackSubmit(comment)}
      />
    </Box>
  </Box>
)

const isInputOpenAt = ({ feedback, path }: RowContext, index: number): boolean =>
  feedback.target.state === 'open' && feedback.target.path === path && feedback.target.index === index

const DiffRow = (ui: Ui, line: DiffLine, index: number, context: RowContext) => {
  const { Box, Text } = ui

  if (line.kind === 'hunk') return <Text dimColor wrap="truncate-end">{line.text}</Text>

  const row = LineRow(ui, line, index, context)
  if (!isInputOpenAt(context, index)) return row

  return (
    <Box flexDirection="column">
      {row}
      {FeedbackInput(ui, line, context.handlers)}
    </Box>
  )
}

export const DiffBlock = (
  ui: Ui,
  diff: Exclude<FileDiff, { state: 'collapsed' }>,
  feedback: DiffFeedback,
  handlers: DiffHandlers,
) => {
  const { Box, Text } = ui

  if (diff.state !== 'ready') return <Text dimColor>{NOTICE[diff.state]}</Text>
  if (diff.lines.length === 0) return <Text dimColor>No textual changes.</Text>

  const context: RowContext = { width: gutterWidth(diff.lines), path: diff.path, feedback, handlers }

  return (
    <Box flexDirection="column">
      {diff.lines.map((line, index) => DiffRow(ui, line, index, context))}
      {diff.hidden > 0 && <Text dimColor>… {diff.hidden} more lines not shown</Text>}
    </Box>
  )
}
