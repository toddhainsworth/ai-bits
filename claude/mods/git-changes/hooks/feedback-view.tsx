import type { FeedbackEntry } from '../types'
import { lineReference } from './feedback'
import type { Ui } from './ui'

export type FeedbackActions = {
  onPasteFeedback: () => Promise<unknown>
  onClearFeedback: () => Promise<unknown>
}

const EntryRow = ({ Text }: Ui, entry: FeedbackEntry) => (
  <Text wrap="truncate-end">
    <Text dimColor>
      {entry.path} {lineReference(entry.line)}:
    </Text>{' '}
    {entry.comment}
  </Text>
)

/** The comments left so far, waiting to be pasted into the prompt together; nothing while there are none. */
export const FeedbackSection = (ui: Ui, entries: readonly FeedbackEntry[], actions: FeedbackActions) => {
  const { Box, Button, Text } = ui
  if (entries.length === 0) return undefined

  return (
    <Box flexDirection="column">
      <Text bold color="suggestion">
        Feedback ({entries.length})
      </Text>
      {entries.map(entry => EntryRow(ui, entry))}
      <Box flexDirection="row" gap={1}>
        <Button key="paste-feedback" hotkey="v" variant="secondary" onPress={actions.onPasteFeedback}>
          Paste feedback
        </Button>
        <Button key="clear-feedback" variant="secondary" onPress={actions.onClearFeedback}>
          Clear
        </Button>
      </Box>
    </Box>
  )
}
