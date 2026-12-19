#!/usr/bin/env bash
# Bring this fork up to date with hew3d/hew, then replay ketchup's commits.
#
#   main     tracks upstream Hew and stays unmodified
#   ketchup  holds the fork's commits on top of main
#
# Usage: scripts/update-from-hew.sh
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "Commit or stash local changes before updating from Hew." >&2
  exit 1
fi

current="$(git branch --show-current)"

git fetch upstream
git checkout main
git merge --ff-only upstream/main
git checkout ketchup
git rebase main

echo
echo "ketchup is rebased onto Hew $(git rev-parse --short main)."
if [[ "$current" != "ketchup" && "$current" != "main" ]]; then
  git checkout "$current"
fi
