import type { DiffLine, FileDiff } from '../types'
import type { Ui } from './ui'

type NumberedLine = Exclude<DiffLine, { kind: 'hunk' }>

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

const DiffRow = ({ Box, Text }: Ui, line: DiffLine, width: number) => {
  if (line.kind === 'hunk') return <Text dimColor wrap="truncate-end">{line.text}</Text>

  const { marker, backgroundColor } = ROW_STYLE[line.kind]

  return (
    <Box flexDirection="row" backgroundColor={backgroundColor}>
      <Text dimColor>{String(lineNumberOf(line)).padStart(width)} </Text>
      <Text>{marker} </Text>
      <Box flexGrow={1} flexShrink={1}>
        <Text>{line.text}</Text>
      </Box>
    </Box>
  )
}

export const DiffBlock = (ui: Ui, diff: Exclude<FileDiff, { state: 'collapsed' }>) => {
  const { Box, Text } = ui

  if (diff.state !== 'ready') return <Text dimColor>{NOTICE[diff.state]}</Text>
  if (diff.lines.length === 0) return <Text dimColor>No textual changes.</Text>

  const width = gutterWidth(diff.lines)

  return (
    <Box flexDirection="column">
      {diff.lines.map(line => DiffRow(ui, line, width))}
      {diff.hidden > 0 && <Text dimColor>… {diff.hidden} more lines not shown</Text>}
    </Box>
  )
}
