import type { LineCounts } from '../types'

export type LineTotals = { added: number; removed: number }

// Generated files a reviewer skims past, so they don't count towards the branch's size.
const GENERATED = [
  /(^|\/)(yarn\.lock|package-lock\.json|pnpm-lock\.yaml|composer\.lock|Gemfile\.lock|Cargo\.lock|poetry\.lock)$/,
  /\.snap$/,
]

export const isGenerated = (path: string): boolean => GENERATED.some(pattern => pattern.test(path))

export const branchSize = (counts: Map<string, LineCounts>): LineTotals => {
  const size = { added: 0, removed: 0 }
  for (const [path, count] of counts) {
    if (count === 'binary' || isGenerated(path)) continue
    size.added += count.added
    size.removed += count.removed
  }

  return size
}
