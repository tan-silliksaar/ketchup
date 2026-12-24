# Ketchup

Ketchup is a fork of [Hew](https://github.com/hew3d/hew). The app's display
name is Ketchup. The native document format is still `.hew`, and internal
crate and protocol names are unchanged, so upstream updates stay mergeable.

Hew is AGPL-3.0. This fork keeps that license. Ketchup is not the official
Hew app.

## Branches and remotes

| Name | Role |
| --- | --- |
| `upstream` | `https://github.com/hew3d/hew.git` |
| `main` | Unmodified mirror of Hew |
| `ketchup` | This fork: Hew plus a small set of local commits |

Keep ketchup's own work on the `ketchup` branch, as commits on top of
`main`. The fewer files those commits touch, the easier each update is.

## Apply a Hew update

```sh
scripts/update-from-hew.sh
```

That fetches Hew, fast-forwards `main`, and rebases `ketchup` onto it. If a
rebase stops on a conflict, resolve it, `git add` the files, then
`git rebase --continue`. When `main` moved, the script also increments
Ketchup's Help-menu version (`app/src/ketchupVersion.ts`). Commit that
bump with the rest of the update.

`README.md` is the Ketchup header in `README.ketchup.md` plus Hew’s
README from `main`. The update script rebuilds that file, so a Hew README
change does not have to be merged by hand. After editing the header, run
`scripts/refresh-ketchup-readme.sh`.

To do the same steps by hand:

```sh
git fetch upstream
git checkout main
git merge --ff-only upstream/main
git checkout ketchup
git rebase main
scripts/refresh-ketchup-readme.sh
```

## What this fork changes

The full inventory is in [CHANGES.md](CHANGES.md). Keep that file current
whenever Ketchup changes.

## Add another local change

1. Work on `ketchup`.
2. Describe the change in `CHANGES.md`.
3. Commit the change.
4. Next Hew update: run `scripts/update-from-hew.sh` and resolve conflicts
   only in the files ketchup actually changed.
