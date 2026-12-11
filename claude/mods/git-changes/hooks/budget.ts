import type { LineCounts } from '../types'

/** Lines added + removed: amber from `warn`, red from `over`, the ceiling for an effective review. */
export const BUDGET = { warn: 200, over: 400 } as const

export type BudgetLevel = 'ok' | 'warn' | 'over'

// Generated files a reviewer skims past, so they don't count against the budget.
const GENERATED = [
  /(^|\/)(yarn\.lock|package-lock\.json|pnpm-lock\.yaml|composer\.lock|Gemfile\.lock|Cargo\.lock|poetry\.lock)$/,
  /\.snap$/,
]

export const isGenerated = (path: string): boolean => GENERATED.some(pattern => pattern.test(path))

export const budgetLines = (counts: Map<string, LineCounts>): number => {
  let lines = 0
  for (const [path, count] of counts) {
    if (count === 'binary' || isGenerated(path)) continue
    lines += count.added + count.removed
  }

  return lines
}

export const budgetLevel = (lines: number): BudgetLevel => {
  if (lines >= BUDGET.over) return 'over'
  if (lines >= BUDGET.warn) return 'warn'
  return 'ok'
}
