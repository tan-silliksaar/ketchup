#!/usr/bin/env bash
# Increment Ketchup's Help-menu version (patch). Called after ketchup is
# rebased onto a newer Hew main.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
file="$root/app/src/ketchupVersion.ts"

current="$(sed -n "s/.*export const KETCHUP_VERSION = '\\([0-9][0-9]*\\.[0-9][0-9]*\\.[0-9][0-9]*\\)'.*/\\1/p" "$file")"
if [[ -z "$current" ]]; then
  echo "Could not read KETCHUP_VERSION from $file." >&2
  exit 1
fi

IFS=. read -r major minor patch <<< "$current"
next="$major.$minor.$((patch + 1))"

tmp="$(mktemp)"
sed "s/export const KETCHUP_VERSION = '$current'/export const KETCHUP_VERSION = '$next'/" "$file" > "$tmp"
mv "$tmp" "$file"

echo "Ketchup version $current -> $next"
