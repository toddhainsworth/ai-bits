import type { Budget } from '../types'
import { BUDGET, type BudgetLevel, budgetLevel } from './budget'
import type { Ui } from './ui'

const LEVEL_COLOR: Record<BudgetLevel, string> = { ok: 'success', warn: 'warning', over: 'error' }

export type CountedBudget = Extract<Budget, { state: 'counted' }>

export const BudgetBand = ({ Box, Text }: Ui, budget: CountedBudget) => (
  <Box flexDirection="row" gap={1}>
    <Text dimColor>Diff budget</Text>
    <Text bold color={LEVEL_COLOR[budgetLevel(budget.lines)]}>
      {budget.lines}/{BUDGET.over} lines
    </Text>
    <Text dimColor wrap="truncate-end">vs {budget.base}</Text>
  </Box>
)
