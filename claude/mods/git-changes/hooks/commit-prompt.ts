const WORK_BRANCH = /^(feature|fix|hotfix|epic)\//

export const isWorkBranch = (branch: string): boolean => WORK_BRANCH.test(branch)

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
