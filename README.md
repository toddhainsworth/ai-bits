# ai-bits

Personal AI configuration and tooling — agent settings, custom skills, and anything else that makes a new machine feel like home.

## Setup

**Prerequisites:** `git`, plus `jq` for the Claude Code status line

```bash
git clone <your-remote-url> ~/src/ai-bits
cd ~/src/ai-bits
./install.sh            # every tool
./install.sh claude     # just one
```

`install.sh` runs `<tool>/install.sh` for each tool folder that has one. Each creates symlinks from the tool's config folder (e.g. `~/.claude/`) into this repo. Existing files are backed up automatically. After it runs, restart your agents.

### Adding a tool

Create `<tool>/install.sh` that sources `lib/common.sh` and links that tool's files with `symlink` / `symlink_dir`. Point it at `shared/AGENTS.md` rather than copying the instructions. `./install.sh` picks it up automatically.

### Third-party skills and plugins

None of these are vendored here. They come from two places:

- **Claude Code plugins** — `claude/settings.json` lists the marketplaces (`extraKnownMarketplaces`) and enabled plugins (`enabledPlugins`), so Claude Code fetches them itself once the settings are linked.
- **Standalone skills** — installed via [`npx skills`](https://github.com/vercel-labs/skills), which can install into several agent tools. Reinstall them with:

```bash
npx skills add <owner/repo>
```

---

## What's in here

### `shared/`

Content that isn't tied to one tool. Each tool's install links or imports it rather than keeping its own copy.

| File | Purpose |
|---|---|
| `AGENTS.md` | Global instructions for every agent session — about me, coding standards, workflow rules, communication preferences. Linked to `~/.claude/AGENTS.md`, which `claude/CLAUDE.md` imports. |

### `claude/`

| File | Target | Purpose |
|---|---|---|
| `CLAUDE.md` | `~/.claude/CLAUDE.md` | Imports `shared/AGENTS.md`. Add rules here only if they apply to Claude Code alone. |
| `settings.json` | `~/.claude/settings.json` | Claude Code settings — permissions, env vars, status line config, experimental features. |
| `statusline.sh` | `~/.claude/statusline.sh` | Custom status line script. Shows current project, plan usage with time-to-reset, context window % + total input tokens. |
| `skills/` | `~/.claude/skills/` | Custom skills written for personal use. |
| `mods/` | `~/.claude/mods/` | Local Claude Code mods (plugins with a hooks module). `settings.json` points `CLAUDE_CODE_PLUGIN_DIRS` at the link, so the setting resolves wherever the repo is cloned. Each child folder loads as its own mod in every new session. |

Each mod needs `.claude-plugin/plugin.json`, `hooks/hooks.json` and a hooks module such as `hooks/register.ts`. Check one with `claude plugin validate claude/mods/<name>` and run its tests with `claude plugin test claude/mods/<name>`.

| Mod | Purpose |
|---|---|
| `git-changes` | A Changes pane listing the working tree's changed files with lines added/removed, plus branch details (upstream ahead/behind, commits ahead of `origin/HEAD`, last commit). It doesn't open on startup; run `/changes` to open it. From then on it refreshes after `Bash`/`Edit`/`Write` calls and every 5s; nothing runs git before the first `/changes`. Once the pane has the keyboard (a click or ctrl+x tab), ↑/↓ or `j`/`k` move between files and **space** (or Enter) shows that file's diff against `HEAD` inline under it: numbered lines on the theme's diff-added/removed backgrounds, capped at 500 lines, refreshed with the pane. The pane widens to 120 columns (the engine caps it at 45% of the terminal) while a diff is open and narrows again when it closes; space on the open file, or on any of its lines, closes it. While a diff is open, ↑/↓ and `j`/`k` walk its lines too, between its file row and the next file. **F** (`f` works too, as does Enter) on a line opens a feedback input under it; Enter there adds the comment to a **Feedback (N)** list in the pane, across lines and files, and marks the line with `●`; an empty one, or moving off the input with Tab or a click, cancels. If the diff reloads while you type, the input follows its line, or closes if the line is gone. While the input is open, space, `j`/`k`, the arrows and F go to it rather than the pane. **Paste feedback** (hotkey `v`) appends the whole list to your prompt draft, one ``Feedback for `<file>` line <n> (`<line text>`): <comment>`` line each, without sending it, then empties the list; if the prompt refuses it, the list stays. **Clear** drops the list. Removed lines are referred to as `removed line <old number>`. The list lives in session state, so it survives the mod reloading. PgUp/PgDn scroll the pane. A **Branch & commit** button (hotkey `c` while the pane has focus) sends Claude a prompt to create a `feature/`/`fix/` branch if you're not on one, then commit; on a work branch it reads **Commit**. On a work branch with commits ahead of the base, a **Push & open PR** button (hotkey `p`) asks Claude to push if needed and open a draft PR. The header shows the branch's PR (`gh pr list`, cached for 60s and refreshed after `git push`/`gh pr` commands), and the button hides while that PR is open or merged. The base is `staging` when `origin/staging` exists, otherwise the default branch (`origin/HEAD`); the "commits ahead" header line counts against the same base. Docks beside the chat in the fullscreen renderer from 110 columns, otherwise sits above the prompt. A **Diff** band above the prompt shows, without `/changes`, how big the branch's PR would be: `Diff: +added | −removed` in the diff colours, from the merge-base with the same base to the working tree (committed, staged, unstaged and untracked together; lockfiles, `.snap` files and binaries don't count). Untracked files are counted with one `git grep` per 200 files, so there's no cap. With no remote base, or no merge-base, it counts what's uncommitted against `HEAD`; on an unborn branch it counts from the empty tree. It hides on a clean branch, outside a repo and while a survey holds the band; if git fails mid-refresh the last count stays (the failure goes to the debug log). It refreshes when the session starts, when you send a prompt (catching edits made outside the session), after `Bash`/`Edit`/`Write` calls and with the pane's poll once `/changes` has run, so it never polls by itself; a refresh asked for while one runs makes it load once more when it finishes. To hide it, turn off **Show the Diff band** in `/config` (stored as `pluginConfigs.git-changes.options.showDiffBand` in settings); off, it runs no git either. | −removed` in the diff colours, from the merge-base with the same base to the working tree (committed, staged, unstaged and untracked together; lockfiles, `.snap` files and binaries don't count). With no remote base it counts what's uncommitted against `HEAD`. It hides on a clean branch, outside a repo and while a survey holds the band. It refreshes when the session starts, when you send a prompt (catching edits made outside the session), after `Bash`/`Edit`/`Write` calls and with the pane's poll once `/changes` has run, so it never polls by itself. To hide it, turn off **Show the Changes band** in `/config` (stored as `pluginConfigs.git-changes.options.showChangesBand` in settings); off, it runs no git either. |

---

## Decision log

**Why symlinks instead of copying files?**
Edits in the repo immediately take effect without a sync step. On a new machine the install script recreates the links.

**Why an install script per tool?**
Each tool keeps its config somewhere different, so each one owns its own link list. The root script only finds and runs them, and `lib/common.sh` holds the linking and backup logic so it isn't repeated.

**Why `claude/` subfolder instead of flat root?**
Scoped for future tools — `cursor/`, `copilot/`, etc. can live alongside it without polluting the root.

**Why `shared/AGENTS.md` instead of keeping everything in `CLAUDE.md`?**
Almost none of the instructions are specific to Claude. `AGENTS.md` is what Codex reads natively and what Gemini CLI can be pointed at, so other tools can reuse the same file instead of a copy that drifts.

**Why not track third-party skills?**
`npx skills` handles installs from git repositories. Vendoring the skill files would create a maintenance burden with no upside — the source repo is the source of truth.

**Why load mods from a folder instead of a marketplace?**
A marketplace is probably overkill for a handful of personal mods right now. `CLAUDE_CODE_PLUGIN_DIRS` loads them straight from disk, and it's set in user settings so it applies to every session, including ones the desktop app starts.
