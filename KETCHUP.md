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
`git rebase --continue`.

To do the same steps by hand:

```sh
git fetch upstream
git checkout main
git merge --ff-only upstream/main
git checkout ketchup
git rebase main
```

## What this fork changes

- Display name: window titles, welcome screen, menus, and UI copy say
  Ketchup. Catalogs still contain Hew; the app rewrites the name at load
  (`app/src/branding.ts`).
- Desktop identity: product name `Ketchup`, bundle id `app.ketchup.Ketchup`,
  library folder `~/Ketchup Library`.
- Updates: the official Hew updater endpoint is cleared so this build
  cannot install a Hew release over itself.

## Add another local change

1. Work on `ketchup`.
2. Commit the change.
3. Next Hew update: run `scripts/update-from-hew.sh` and resolve conflicts
   only in the files ketchup actually changed.
