# ai-bits

Personal AI configuration and tooling — agent settings, custom skills, and anything else that makes a new machine feel like home.

## Setup

**Prerequisites:** `git`, `jq`, `curl`

```bash
git clone <your-remote-url> ~/src/ai-bits
cd ~/src/ai-bits
./install.sh
```

The install script creates symlinks from `~/.claude/` into this repo. Existing files are backed up automatically. After it runs, restart your agent.

### Third-party skills

Third-party skills are installed via [`npx skills`](https://github.com/vercel-labs/skills) and are not tracked here. Reinstall them with:

```bash
npx skills add <owner/repo>
```

---

## What's in here

### `claude/`

| File | Target | Purpose |
|---|---|---|
| `CLAUDE.md` | `~/.claude/CLAUDE.md` | Global instructions for every Claude Code session — coding standards, workflow rules, communication preferences. |
| `settings.json` | `~/.claude/settings.json` | Claude Code settings — permissions, env vars, status line config, experimental features. |
| `statusline.sh` | `~/.claude/statusline.sh` | Custom status line script. Shows current project, plan usage with time-to-reset, context window % + total input tokens. |
| `commands/` | `~/.claude/commands/` | Custom slash commands available in every Claude Code session. |
| `ralph/` | `~/.claude/ralph/` | Prompt templates and design notes for `/ralph`. Not under `commands/` so the templates aren't registered as slash commands. |
| `agents/` | `~/.claude/agents/` | Custom sub-agents available in every Claude Code session. |
| `skills/` | `~/.claude/skills/` | Custom skills written for personal use. |

### Commands

Custom slash commands. Each command is a markdown file in `claude/commands/` and becomes available as `/<name>` in Claude Code.

| Command | Description |
|---|---|
| `/ralph` | Autonomous GitHub issue loop — selects, implements, reviews, and closes `ready-for-agent` issues via orchestrated sub-agents. Supports `[N]` to cap the number of issues or `prd <issue>` to process all child issues of a PRD on a shared branch. See [the Ralph design notes](claude/ralph/README.md) for details. |

### `mods/`

Local Claude Code mods (plugins with a hooks module). The install script creates this folder and links it to `~/.claude/mods`, which `settings.json` points `CLAUDE_CODE_PLUGIN_DIRS` at, so the setting resolves wherever the repo is cloned and before any mods exist. Each child folder loads as its own mod in every new session.

Each mod needs `.claude-plugin/plugin.json`, `hooks/hooks.json` and a hooks module such as `hooks/register.ts`. Check one with `claude plugin validate mods/<name>` and run its tests with `claude plugin test mods/<name>`.

---

## Decision log

**Why symlinks instead of copying files?**
Edits in the repo immediately take effect without a sync step. On a new machine the install script recreates the links.

**Why `claude/` subfolder instead of flat root?**
Scoped for future tools — `cursor/`, `copilot/`, etc. can live alongside it without polluting the root.

**Why not track third-party skills?**
`npx skills` handles installs from git repositories. Vendoring the skill files would create a maintenance burden with no upside — the source repo is the source of truth.

**Why load mods from a folder instead of a marketplace?**
A marketplace is probably overkill for a handful of personal mods right now. `CLAUDE_CODE_PLUGIN_DIRS` loads them straight from disk, and it's set in user settings so it applies to every session, including ones the desktop app starts.
