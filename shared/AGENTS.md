# Global Agent Context

## About Me
- Senior Software Engineer, Adelaide, Australia

## Communication
- Concise and technical, bullet points
- When suggesting a change, give a one-line reason for anything non-obvious
- Documentation prose: one paragraph per line, let the editor wrap

## Coding Standards

### General
- Run the test suite before reporting work as done
- In TypeScript projects, run the project's lint-fix script before committing
- Keep code simple and plain
- Leave the module/function better than you found it
    - Keep scope tight; offer follow-up tickets for housekeeping
    - If your change would duplicate logic, fix it in place instead

### Sins
These are things I _really_ care about.
- Type precisely in TypeScript: `unknown` plus narrowing, or a real type
- Flat control flow with early returns
- Small, single-responsibility, testable functions
- Self-explanatory code; comments only to explain a decision
- Use the project's logger for debugging where one is set up

### Commit Messages
- Imperative mood
- With a ticket: `<TICKET>: <MESSAGE>`
- Without a ticket: `<TYPE>: <MESSAGE>`, using a Conventional Commits type; ask if the type isn't obvious

### Branching
- With a ticket: `{feature|epic|hotfix}/<TICKET>_snake_description`, e.g. `feature/AAA-00_task_description`
- Without a ticket: `feature/snake_description`, or ask

## Workflow Rules
- **Committing**: Ask before every commit
- **Staging**: Check what's already staged first (I may have added things), then stage files by explicit path
- **Pull Requests**: Ask before creating one
- **Merging**: Keep branches after merging a PR: merge without `--delete-branch` and leave local and remote branches in place
- **Slicing**: Split work into small, iterative deliverables; each slice ships its own documentation updates
- **Sub-agents and skills**: Invoking a skill authorises its documented process (sub-agents, fan-out, workflows): follow it as written. Unprompted fan-out still needs asking.
