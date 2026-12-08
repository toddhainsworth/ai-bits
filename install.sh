#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLAUDE_DIR="$HOME/.claude"

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

info()    { printf "${GREEN}[ok]${NC}    %s\n" "$1"; }
warn()    { printf "${YELLOW}[warn]${NC}  %s\n" "$1"; }
skipped() { printf "${YELLOW}[skip]${NC}  %s\n" "$1"; }
err()     { printf "${RED}[err]${NC}   %s\n" "$1"; }

symlink() {
  local src="$1"
  local dst="$2"

  if [ -L "$dst" ]; then
    current_target=$(readlink "$dst")
    if [ "$current_target" = "$src" ]; then
      skipped "$dst already points to $src"
      return
    else
      warn "$dst exists but points to $current_target — relinking to $src"
      rm "$dst"
    fi
  elif [ -e "$dst" ]; then
    local backup="${dst}.bak.$(date +%Y%m%d%H%M%S)"
    warn "$dst exists as a real file — backing up to $backup"
    mv "$dst" "$backup"
  fi

  ln -s "$src" "$dst"
  info "linked $dst -> $src"
}

symlink_dir() {
  local src="$1"
  local dst="$2"

  mkdir -p "$dst"
  for file in "$src"/*; do
    [ -e "$file" ] || continue
    symlink "$file" "$dst/$(basename "$file")"
  done
}

remove_stale_link() {
  local dst="$1"

  [ -L "$dst" ] || return 0
  case "$(readlink "$dst")" in
    "$REPO_DIR"/*)
      rm "$dst"
      info "removed stale link $dst"
      ;;
  esac
}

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

check_deps() {
  local missing=()
  for cmd in jq curl git; do
    command -v "$cmd" &>/dev/null || missing+=("$cmd")
  done
  if [ ${#missing[@]} -gt 0 ]; then
    err "Missing dependencies: ${missing[*]}"
    err "Install them before running this script."
    exit 1
  fi
}

main() {
  echo "Installing ai-bits configuration..."
  echo

  check_deps

  mkdir -p "$CLAUDE_DIR"

  # Claude Code config
  symlink "$REPO_DIR/shared/AGENTS.md"     "$CLAUDE_DIR/AGENTS.md"
  symlink "$REPO_DIR/claude/CLAUDE.md"     "$CLAUDE_DIR/CLAUDE.md"
  symlink "$REPO_DIR/claude/settings.json" "$CLAUDE_DIR/settings.json"
  symlink "$REPO_DIR/claude/statusline.sh" "$CLAUDE_DIR/statusline.sh"

  # Links left behind by the removed /ralph command
  remove_stale_link "$CLAUDE_DIR/commands/ralph.md"
  remove_stale_link "$CLAUDE_DIR/ralph"

  # Custom agents
  symlink_dir "$REPO_DIR/claude/agents" "$CLAUDE_DIR/agents"

  # Custom skills
  symlink_dir "$REPO_DIR/claude/skills" "$CLAUDE_DIR/skills"

  # Local mods, loaded via CLAUDE_CODE_PLUGIN_DIRS in settings.json
  warn_old_mods
  symlink "$REPO_DIR/claude/mods" "$CLAUDE_DIR/mods"

  echo
  echo "Done. Restart your agent to pick up the new settings."
  echo
  echo "Third-party skills are not tracked here. Reinstall them with:"
  echo "  npx skills add <owner/repo>"
}

main "$@"
