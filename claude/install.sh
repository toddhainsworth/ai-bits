#!/usr/bin/env bash
# Links Claude Code config into ~/.claude. Run directly or via ../install.sh.
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../lib/common.sh"

CLAUDE_DIR="$HOME/.claude"

# Mods used to live in an untracked mods/ at the repo root
warn_old_mods() {
  local old="$REPO_DIR/mods"

  [ -d "$old" ] || return 0
  if [ -n "$(ls -A "$old")" ]; then
    warn "$old still has mods in it — move them to $REPO_DIR/claude/mods"
  else
    rmdir "$old"
    info "removed empty $old"
  fi
}

main() {
  echo "Claude Code"

  # jq is used by the status line
  require_cmds jq

  mkdir -p "$CLAUDE_DIR"

  # Shared instructions, imported by CLAUDE.md
  symlink "$REPO_DIR/shared/AGENTS.md"     "$CLAUDE_DIR/AGENTS.md"

  # Claude Code config
  symlink "$REPO_DIR/claude/CLAUDE.md"     "$CLAUDE_DIR/CLAUDE.md"
  symlink "$REPO_DIR/claude/settings.json" "$CLAUDE_DIR/settings.json"
  symlink "$REPO_DIR/claude/statusline.sh" "$CLAUDE_DIR/statusline.sh"

  # Links left behind by the removed /ralph command and custom agents
  remove_stale_link "$CLAUDE_DIR/commands/ralph.md"
  remove_stale_link "$CLAUDE_DIR/ralph"
  for agent in "$CLAUDE_DIR"/agents/*; do
    remove_stale_link "$agent"
  done

  # Custom skills
  symlink_dir "$REPO_DIR/claude/skills" "$CLAUDE_DIR/skills"

  # Local mods, loaded via CLAUDE_CODE_PLUGIN_DIRS in settings.json
  warn_old_mods
  symlink "$REPO_DIR/claude/mods" "$CLAUDE_DIR/mods"
}

main "$@"
