import type { BranchSize } from '../types'
import type { Ui } from './ui'

export type CountedBranchSize = Extract<BranchSize, { state: 'counted' }>

export const BranchSizeBand = ({ Text }: Ui, size: CountedBranchSize) => (
  <Text>
    <Text dimColor>Changes:</Text> <Text color="diffAdded">+{size.added}</Text> <Text dimColor>|</Text>{' '}
    <Text color="diffRemoved">−{size.removed}</Text>
  </Text>
)
