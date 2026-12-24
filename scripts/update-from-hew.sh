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

# README.md is rebuilt from the Ketchup header and Hew's README, so a
# Hew README change does not stop the rebase.
readme_merge=(
  -c "merge.ketchup-readme.name=Rebuild Ketchup README from Hew"
  -c "merge.ketchup-readme.driver=scripts/merge-ketchup-readme.sh %O %A %B %P"
)

refresh_readme() {
  scripts/refresh-ketchup-readme.sh
}

rebase_ketchup() {
  if git "${readme_merge[@]}" rebase main; then
    return 0
  fi

  while [[ -d .git/rebase-merge || -d .git/rebase-apply ]]; do
    mapfile -t unmerged < <(git diff --name-only --diff-filter=U)
    if [[ ${#unmerged[@]} -eq 1 && "${unmerged[0]}" == "README.md" ]]; then
      refresh_readme
      git add README.md README.ketchup.md
      if GIT_EDITOR=true git "${readme_merge[@]}" rebase --continue; then
        return 0
      fi
      continue
    fi
    return 1
  done
  return 1
}

git fetch upstream
main_before="$(git rev-parse main)"
git checkout main
git merge --ff-only upstream/main
main_after="$(git rev-parse main)"
git checkout ketchup
rebase_ketchup
refresh_readme

if [[ "$main_before" != "$main_after" ]]; then
  scripts/bump-ketchup-version.sh
  echo "Ketchup version bumped after merging Hew main. Commit that bump on ketchup."
fi

if ! git diff --quiet -- README.md || ! git diff --cached --quiet -- README.md; then
  echo "README.md was rebuilt from README.ketchup.md and Hew's README." >&2
  echo "Commit that refresh on ketchup." >&2
  exit 1
fi

echo
echo "ketchup is rebased onto Hew $(git rev-parse --short main)."
if [[ "$current" != "ketchup" && "$current" != "main" ]]; then
  git checkout "$current"
fi
