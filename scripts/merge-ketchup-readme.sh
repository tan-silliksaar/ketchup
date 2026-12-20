#!/usr/bin/env bash
# Git merge driver for README.md.
#
#   scripts/merge-ketchup-readme.sh %O %A %B %P
#
# Rebuilds the Ketchup README from README.ketchup.md and main's README,
# so a Hew README update does not conflict with the fork header.
set -euo pipefail

ours="${2:-}"
if [[ -z "$ours" ]]; then
  echo "merge-ketchup-readme.sh: missing merge output path" >&2
  exit 1
fi

root="$(git rev-parse --show-toplevel)"
"$root/scripts/refresh-ketchup-readme.sh"
cp "$root/README.md" "$ours"
