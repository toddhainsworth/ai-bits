import type { BranchInfo } from '../types'

const WORK_BRANCH = /^(feature|fix|hotfix|epic)\//

export const isWorkBranch = (branch: string): boolean => WORK_BRANCH.test(branch)

export const needsPush = (branch: BranchInfo): boolean => branch.upstream === undefined || (branch.ahead ?? 0) > 0

const COMMIT_STEPS = [
  "- Check what's already staged, then stage the relevant files by name. Never `git add .` or `git add -A`.",
  '- Write the commit message following my commit conventions.',
  "- Pressing this button is my go-ahead to commit. Don't push.",
]

const BRANCH_STEP =
  "- Create a `feature/` or `fix/` branch following my branch naming conventions, choosing the prefix from what the changes do. If a ticket applies and you don't know it, ask me."

export const commitPrompt = (branch: string): string =>
  isWorkBranch(branch)
    ? [`Commit the current changes on \`${branch}\`.`, ...COMMIT_STEPS].join('\n')
    : [`Create a branch and commit the current changes. I'm on \`${branch}\`.`, BRANCH_STEP, ...COMMIT_STEPS].join(
        '\n',
      )

export const prPrompt = (branch: string, baseRef: string): string => {
  const base = baseRef.replace(/^origin\//, '')

  return [
    `Push \`${branch}\` and open a draft PR against \`${base}\`.`,
    `- If \`${branch}\` has no upstream or is ahead of it, push it with \`git push -u origin ${branch}\`. Don't force-push; if the push is rejected, stop and tell me why.`,
    `- If a PR already exists for \`${branch}\`, give me its link instead of opening another.`,
    `- Otherwise run \`gh pr create --draft --base ${base}\`, with a title and description written from the commits since \`${baseRef}\`, following my conventions.`,
    '- Pressing this button is my go-ahead to push and open the PR. Give me the PR link when done.',
  ].join('\n')
}
