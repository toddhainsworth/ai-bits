#!/usr/bin/env bash
# Installs config for each tool that has a <tool>/install.sh.
# Usage: ./install.sh [tool...]   (no arguments installs every tool)
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/common.sh"

available_tools() {
  for script in "$REPO_DIR"/*/install.sh; do
    basename "$(dirname "$script")"
  done
}

main() {
  local tools=()
  if [ $# -gt 0 ]; then
    tools=("$@")
  else
    while IFS= read -r tool; do
      tools+=("$tool")
    done < <(available_tools)
  fi

  for tool in "${tools[@]}"; do
    if [ ! -f "$REPO_DIR/$tool/install.sh" ]; then
      err "Unknown tool: $tool (available: $(available_tools | paste -sd ' ' -))"
      exit 1
    fi
  done

  echo "Installing ai-bits configuration..."
  for tool in "${tools[@]}"; do
    echo
    bash "$REPO_DIR/$tool/install.sh"
  done

  echo
  echo "Done. Restart your agents to pick up the new settings."
  echo
  echo "Third-party skills and plugins are not tracked here. See the README to reinstall them."
}

main "$@"
