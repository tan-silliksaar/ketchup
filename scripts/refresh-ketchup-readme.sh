#!/usr/bin/env bash
# Rebuild README.md as the Ketchup header plus Hew's README from main.
#
# README.ketchup.md is Ketchup-only, so a Hew update never edits it.
# Hew's README stays byte-for-byte below the marker, so the next update
# can replace that part from main.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

header="README.ketchup.md"
marker="<!-- ketchup-readme:hew -->"
out="README.md"

if [[ ! -f "$header" ]]; then
  echo "Missing $header" >&2
  exit 1
fi

if ! git rev-parse --verify --quiet main:README.md >/dev/null; then
  echo "main:README.md is not available; cannot rebuild $out." >&2
  exit 1
fi

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

{
  cat "$header"
  printf '\n%s\n\n' "$marker"
  git show main:README.md
} > "$tmp"

if [[ -f "$out" ]] && cmp -s "$tmp" "$out"; then
  exit 0
fi

mv "$tmp" "$out"
trap - EXIT
