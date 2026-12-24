# Ketchup changes from Hew

This file lists every way Ketchup differs from [Hew](https://github.com/hew3d/hew).
Update it in the same change that alters the fork.

Ketchup is based on Hew `main`. Compare with `git diff main...ketchup`.

## Unchanged on purpose

These stay as in Hew so upstream updates remain mergeable and files stay
compatible:

- Native document format: `.hew`
- Internal crate names, including `hew-cli`
- Environment variables named `HEW_*`
- Live-protocol method names such as `hew.meta.hello`
- Source strings and translation catalogs, which still say Hew

## Display name

The running app is named **Ketchup**.

- `app/src/branding.ts` is the display-name source. It rewrites user-facing
  `Hew` to `Ketchup` and leaves `.hew`, `hew-cli`, and similar identifiers
  alone. The rewrite uses `split`/`join` so the production typecheck, which
  still targets ES2020, accepts it.
- `app/src/i18n/activate.ts` brands each catalog as it loads, so window
  titles, menus, settings, and other UI copy say Ketchup.
- `app/index.html` title is `Ketchup`.
- `app/vite.config.ts` PWA name and short name are `Ketchup` / `Ketchup Beta`.
- The welcome screen draws the word **Ketchup** as text instead of the
  outlined Hew wordmark (`app/src/panels/WelcomeScreen.tsx`). The lockup
  viewBox is tall enough for the ketchup mark, so the bottle is not
  clipped on the startup rail.
- Desktop native menus rewrite Hew labels to Ketchup when the JSON is
  parsed (`shells/tauri/src-tauri/src/menu_labels.rs`). The generated
  `menu.*.json` files stay as upstream wrote them.
- `app/src/branding.test.ts` covers the rewrite rules.
- Browser dirty-state checks read the branded window title
  (`app/e2e/dirty-state.spec.ts`). Profile and Library viewer checks read
  the branded refusal text (`app/e2e/profiles.spec.ts`,
  `app/e2e/viewer-library.spec.ts`).

## Desktop identity

Ketchup installs beside Hew and does not share Hew’s app identity.

| Hew | Ketchup |
| --- | --- |
| Product name `Hew` | `Ketchup` |
| Bundle id `com.hew3d.Hew` | `app.ketchup.Ketchup` |
| Window title `Hew` | `Ketchup` |
| File association `Hew Model` | `Ketchup Model` |
| Default library `~/Hew Library` | `~/Ketchup Library` |

Touched files:

- `shells/tauri/src-tauri/tauri.conf.json`
- `shells/tauri/src-tauri/tauri.macos.conf.json`
- `shells/tauri/src-tauri/src/main.rs`
- `crates/library/src/dir.rs`
- `crates/plugin-host/src/store.rs` and `crates/plugin-host/tests/store.rs`
- Flatpak update commands in `shells/tauri/src-tauri/src/install_channel.rs`
  and `shells/tauri/src-tauri/src/update_state.rs`

`.hew` remains the file extension. The association name and description
are the parts that say Ketchup.

## Live session folders

The desktop shell and `hew-cli` look for each other in Ketchup-specific
runtime folders, so a running Hew session is left alone.

- macOS: `~/Library/Application Support/Ketchup/run`
- Windows: `%LOCALAPPDATA%\Ketchup\run`
- Linux fallback: `/tmp/ketchup-run-<uid>`
- Discovery files live under `.../ketchup/` instead of `.../hew/`
- macOS launch uses `open -a Ketchup`

Touched files:

- `crates/hew-cli/src/live.rs` and its live tests, including
  `crates/hew-cli/tests/live_mcp_handshake.rs`
- `shells/tauri/src-tauri/src/live.rs`
- `shells/tauri/e2e/specs/lifecycle-events.e2e.ts`
- `shells/tauri/src-tauri/src/live_router.rs` treats `Ketchup` as a
  placeholder window title, the same way Hew treated `Hew`

## Drawing: same shortcut starts a new gesture

While a draw is under way, pressing that tool’s shortcut again ends the
current gesture and starts a fresh one, the same as Escape then the
shortcut. In Hew, Line keeps adding segments until Escape; L is ignored.

This applies to every tool whose shortcut currently dies mid-gesture
because the tool holds the keyboard (Line, Rectangle, Circle, Polygon,
Arc, and the other tools that capture keys while a gesture is anchored).
A typed measurement still owns its keys: digits stay with the entry, and
a unit letter such as `c` stays with Circle once a length is being typed.
Fillet’s `8s` facet count stays with Fillet the same way, so `s` does not
switch to Scale.

Another tool’s shortcut also works mid-gesture: Line then C starts Circle
without Escape first. Orbit (`O`), Pan (`H`), and Zoom (`Z`) borrow the
view without cancelling the unfinished drawing. Pressing that drawing
tool’s shortcut again, or choosing it from the rail, returns to the same
gesture. Choosing Select or a different model tool drops the parked
gesture.

Touched files:

- `app/src/keymap/toolRestart.ts` and `toolRestart.test.ts` (Fillet’s
  armed size counts as a typed entry)
- `app/src/keymap/dispatch.ts`, `dispatch.test.ts`, and `useKeymap.ts`
- `app/src/viewport/Viewport.tsx`
- `app/src/App.tsx` and `app/src/shop/ShopApp.tsx`
- `app/src/tools/ToolController.ts` and `ToolController.test.ts`
- `app/src/tools/types.ts`
- `app/src/tools/LineTool.ts`, `RectangleTool.ts`, `CircleTool.ts`,
  `PolygonTool.ts`, and `ArcTool.ts`

## Drawing: no default lock or projection

Line drawing does not lock to a face, a plane, or an axis unless an arrow
key (or a held plane) asks for it. A snapped point is that point, including
a diagonal to an endpoint off the current face. Arrow keys still lock X, Y,
and Z.

A closed loop that uses a solid’s edge forms a face even when that edge
bounds a face of the solid on the same plane, so two lines from a box’s
top corners up to an apex make the wall. The solid itself is left
untouched. When those faces enclose a space, the solid is made in the same
step.

If that loop was already drawn and the face never formed, drawing the
missing side again, or drawing any later line of the same shape, closes
the face. When the faces then enclose a space against the solid, the
solid is made in the same step.

That close runs only when lines are drawn. Deleting or erasing a line,
moving drawing, and drawing a hole outline on a face do not close leftover
loops, raise walls, or make a solid.

When a draw snaps onto a solid’s edge, the kernel rebuilds the plane’s
regions. Ketchup rematches the loops it meant to close onto that rebuilt
sketch, so a circle across a face corner leaves only the crescent past
the edge as free drawing.

Touched files:

- `app/src/tools/LineTool.ts` and its tests
- `crates/kernel/src/document/draft.rs`
- `crates/kernel/tests/wire_faces_specs.rs`

## Delete Stray Lines

Follow Me and ordinary drawing can leave hundreds of leftover lines:
blue drawing that belongs to no solid, and orange drawing on a solid’s
face. Hew can only delete those one by one. Ketchup adds **Delete Stray
Lines** at the bottom of Edit, with shortcut **Ctrl+Del**. It removes
every orange or blue line that can go without changing a solid. Imported
drawing, which uses the plain edge ink, stays. A solid’s own edges stay.

Touched files:

- `app/src/tools/strayLines.ts` and `strayLines.wasm.test.ts`
- `app/src/panels/MenuBar.tsx` and `MenuBar.test.tsx`
- `app/src/preview/__snapshots__/sharedUiUnchanged.test.tsx.snap`
- `app/src/viewport/Viewport.tsx`, `app/src/App.tsx`
- `app/src/keymap/defaults.ts`, `app/src/palette/registry.ts`
- Native menu wiring in `shells/tauri/src-tauri/src/main.rs`
- Message catalogs and native menu label files

## Move Point

Hew has no way to move a solid’s corner: a line drawn from that corner is
not attached, so moving the line leaves the solid unchanged. Ketchup adds
**Move Point** in Modify, directly below Move.

Select the tool, click a point, and hold Ctrl to add or remove points.
Then move them the same way as Move: click a base, click the destination,
lock an axis with the arrow keys, or type a distance. Only the selected
points move. Faces that the move warps split so the solid stays planar
and watertight.

The default shortcut is **Shift+M**, beside Move’s **M**. Settings ▸
Controls can still rebind it.

Touched files:

- `app/src/tools/MovePointTool.ts` and its tests
- `app/src/tools/toolRegistry.ts`, `toolIcons.ts`, `registrations/modify.ts`,
  `registrations/index.ts`, `panels/toolsMenuModel.ts`
- `app/src/keymap/defaults.ts`
- The Modify rail check in `app/e2e/ui-org.spec.ts`
- `crates/kernel/src/move_points.rs`, `document/curves.rs`,
  `tests/move_points_specs.rs`
- `crates/wasm-api/src/lib.rs` and `recording.rs`
- Native Tools menu in `shells/tauri/src-tauri/src/main.rs`

## Hole

Modify has **Hole** (`Shift+C`). Draw a circle the same way as Circle,
including a typed radius. As soon as the circle is finished, Ketchup
pushes it — never pulls — far enough to pass every solid in that one
direction, and subtracts the cutter from each object it touches. The
result is one undo step.

Touched files:

- `app/src/tools/HoleTool.ts`, `holeCut.ts`, and `holeCut.wasm.test.ts`
- `app/src/tools/CircleTool.ts` (the in-progress circle Hole reads)
- `app/src/tools/toolRegistry.ts`, `toolIcons.ts`, `registrations/modify.ts`,
  `registrations/index.ts`, `panels/toolsMenuModel.ts`
- `app/src/keymap/defaults.ts`
- Native Tools menu in `shells/tauri/src-tauri/src/main.rs`
- The Modify rail check in `app/e2e/ui-org.spec.ts`

## Fillet and Chamfer

Hew keeps Fillet and Chamfer behind the Preview wall, so a production
Hew build has neither tool. Production Ketchup ships both: Fillet on the
Modify rail (`Shift+F`), Chamfer in the Tools menu, the dock chip, Library
profiles, and the `hew.solid.fillet` / `hew.solid.chamfer` commands.

Touched files:

- `preview-features.json` (the Fillet and Chamfer entry is gone)
- `crates/api/src/preview.rs`, `commands/library.rs`, and the blend API tests
  (corpus tables that rebuild models with Revolve or Soften stay preview-only)
- `app/src/preview/`, Fillet tests, menus, Library, and the shared UI snapshots
- Learn chapters under `site/src/content/learn/`
- Generated API artifacts: `docs/API_REFERENCE.gen.md`, `app/src/api/hewApi.gen.ts`

## Save in Electron browsers

Hew’s web save uses the File System Access picker. In an Electron browser
such as Cursor’s, that picker creates the destination file and then
`createWritable()` is refused, so Save As left a 0-byte `.hew` and a
short-lived error. Ketchup skips that picker in Electron and downloads
the bytes instead, which writes a real file to the browser’s download
folder. A save failure stays on screen until it is dismissed.

Touched files:

- `app/src/io/webFileHost.ts` and its tests
- `app/src/App.tsx`

## Icon

Ketchup uses `ketchup.svg` as its mark: a red `#D2232A` wireframe bottle
on the same 100-unit canvas as Hew’s cube. The SVG favicon is that bare
mark. App, PWA, and desktop icons put the mark on a cream `#F3EDE3` tile.
The macOS icon keeps the margined squircle. The maskable PWA icon is a
full-bleed cream square with the mark at 80%.

Touched files:

- `ketchup.svg` and `brand/ketchup-*.svg`, plus regenerated
  `brand/png/ketchup-*.png`
- `app/public/favicon.svg`, `favicon.png`, `apple-touch-icon.png`, and
  `pwa-*.png`
- `app/src/TitleBar.tsx`, `app/src/panels/WelcomeScreen.tsx`,
  `app/src/shop/icons.tsx`
- `shells/tauri/src-tauri/icons/`
- `site/public/favicon.svg`, `favicon-32.png`, `apple-touch-icon.png`,
  `og-default.png`, and `site/public/brand/`
- `site/src/components/Hero.astro`, `FeatureCard.astro`,
  `site/src/pages/404.astro`
- `tools/docs-videos/capture-lib.mjs` watermark
- `brand/README.md` and `docs/dev/BRAND.md`

Hew’s `brand/hew-*` sources stay in the tree so upstream brand updates
still merge. Shipped icons are regenerated from the ketchup sources.

## Welcome screen install

The welcome screen offers **Install Ketchup** when the site is not
already running as an installed app. Chrome and Edge open the browser
install dialog. Safari shows the Add to Home Screen or Add to Dock
steps. Firefox is told to use a browser that can install the app. The
offer is hidden in the desktop shell and in an already installed window.

Touched files:

- `app/src/io/pwaInstall.ts` and its tests
- `app/src/panels/WelcomeScreen.tsx` and its tests
- `app/src/main.tsx`

## PWA file handlers

The installable web app declares `.hew` and `.skp` file handlers. On
desktop Chrome and Edge, installing Ketchup registers those extensions
with the OS, and opening such a file launches the app and loads the
document.

Touched files:

- `app/vite.config.ts`
- `app/src/io/pwaFileLaunch.ts` and its tests
- `app/src/main.tsx`
- `app/src/App.tsx`
- `app/src/pwaManifest.test.ts`

## Marketing website

`www.ketchup.zone` is a homepage for the browser app. The web build
writes it as `home.html` beside the app’s `index.html`, so one Bunny
storage folder can serve both hosts. The page presents Ketchup as a
free 3D modeling software for 3D printing, compares it with SketchUp
and Hew, and says that models are not uploaded. The Hew comparison
covers line drawing, closing solids from drawn lines, and Move Point.
It follows `prefers-color-scheme` and shows one screenshot of a
ketchup-bottle model, chosen for the current screen size. The main
button opens `https://app.ketchup.zone`. The footer carries
`© Tan Silliksaar 2026` and a link to the GitHub source. The page
has title, description, Open Graph, Twitter, and JSON-LD tags,
and a 1200×630 social image made from the ketchup mark. The web
build also publishes `robots.txt` and `llms.txt` at the site root.

Touched files:

- `shells/web/home/`
- `shells/web/robots.txt`
- `shells/web/llms.txt`
- `shells/web/copy-home.mjs`
- `shells/web/package.json`
- `scripts/deploy-bunny.mjs`
- `app/vite.config.ts`
- `app/src/library/sourcesServiceWorker.test.ts`

## Web deploy

A push to `ketchup` builds the production web app — the installable PWA —
and uploads `shells/web/dist` to Bunny Storage at
`https://storage.bunnycdn.com/ketchup`. The workflow reads the storage
zone password from the GitHub secret `BUNNY_KEY`. `main` stays the Hew
mirror and is not deployed. When no `v*` release tag is reachable, the
build keeps the version in `app/package.json`. The kernel step also
builds the viewer's SketchUp module, which the production copy now
requires.

Touched files:

- `.github/workflows/deploy-web.yml`
- `scripts/deploy-bunny.mjs`

## Scheduled GitHub jobs

Hew runs several GitHub Actions on a timer. Ketchup does not schedule any
of them. The workflows remain, and a manual dispatch still runs them.
Audit also still runs on pushes and pull requests.

- Windows nightly: `.github/workflows/windows-nightly.yml`
- E2E WebKit: `.github/workflows/e2e-webkit.yml`
- Fuzz: `.github/workflows/fuzz.yml`
- Audit: `.github/workflows/audit.yml`
- Relay probe: `.github/workflows/relay-probe.yml`

## Updates

The official Hew updater endpoint is cleared in
`shells/tauri/src-tauri/tauri.conf.json`. A Ketchup build will not install
a Hew release over itself.

## README

GitHub shows a Ketchup README. The top is the ketchup lockup and a
pointer to this file. Hew’s README follows unchanged, including Hew’s
own lockup, links, and wording.

`README.ketchup.md` holds only the Ketchup header. `README.md` is that
header, a marker, and `main:README.md`. A Hew update therefore replaces
the Hew half without rewriting the header.
`scripts/refresh-ketchup-readme.sh` rebuilds `README.md`.
`scripts/update-from-hew.sh` runs that rebuild, and a merge driver in
`.gitattributes` does the same if `README.md` conflicts during the rebase.

Touched files:

- `README.md`
- `README.ketchup.md`
- `.gitattributes`
- `scripts/refresh-ketchup-readme.sh`
- `scripts/merge-ketchup-readme.sh`
- `scripts/update-from-hew.sh`

## Export remembers the last format

File ▸ Export opens on the format of the last Export, including after
the app is closed. The choice is stored in `localStorage`. The first
Export, with nothing stored, still starts on glTF.

Touched files:

- `app/src/settings/lastExportFormat.ts` and its tests
- `app/src/panels/ExportDialog.tsx`
- `app/src/App.tsx`

## Version under Help

Help ▸ Ketchup Help shows Ketchup’s own version under that item. It
starts at `1.0.4`. `scripts/update-from-hew.sh` increments the patch
number whenever ketchup is rebased onto a newer Hew `main`.

Touched files:

- `app/src/ketchupVersion.ts`
- `app/src/panels/MenuBar.tsx`
- `shells/tauri/src-tauri/src/main.rs`
- `shells/tauri/src-tauri/tests/menu_gating.rs` (the version item is display-only)
- `scripts/bump-ketchup-version.sh`
- `scripts/update-from-hew.sh`

## Fork maintenance files

These files exist only in Ketchup:

- `KETCHUP.md` — remotes, branches, and how to take a Hew update
- `CHANGES.md` — this inventory
- `README.ketchup.md` — the Ketchup header prepended to Hew’s README
- `scripts/update-from-hew.sh` — fetch Hew into `main` and rebase `ketchup`
- `scripts/refresh-ketchup-readme.sh` — rebuild `README.md` after a Hew update
- `scripts/bump-ketchup-version.sh` — increment the Help-menu version
- `app/src/ketchupVersion.ts` — the Help-menu version
- `.cursor/rules/ketchup-changes.mdc` — keep this file current
