# Brand assets

Ketchup ships the mark in `ketchup.svg`. The files below named `ketchup-*`
are the sources for the shipped favicons, PWA icons, and desktop icons.
Hew’s original `hew-*` files remain so upstream brand updates still merge;
do not regenerate shipped icons from them.

Guidelines for the Hew sources live in
[`../docs/dev/BRAND.md`](../docs/dev/BRAND.md).

## Ketchup inventory

| File | What it is |
| ---- | ---------- |
| `ketchup-mark.svg` | Bare mark, ketchup red — primary |
| `ketchup-mark-charcoal.svg` | Bare mark, charcoal stroke |
| `ketchup-mark-white.svg` | Bare mark, white stroke (on dark) |
| `ketchup-appicon.svg` | App-icon tile: cream rounded square, red mark |
| `ketchup-appicon-maskable.svg` | Full-bleed cream tile, mark at 80% |
| `ketchup-appicon-macos.svg` | macOS app icon (HIG grid: transparent margins) |
| `ketchup-lockup.svg` | Mark + "Ketchup" wordmark |
| `ketchup-og.svg` | Open Graph image: red mark on black |
| `png/ketchup-mark-{512,1024}.png` | Rasterised mark |
| `png/ketchup-appicon-{180,512,1024}.png` | Rasterised app icon |
| `png/ketchup-appicon-macos-1024.png` | Rasterised macOS app icon |
| `png/ketchup-favicon-{32,64}.png` | Rasterised favicon-size app icon |

## Hew inventory (upstream, unused for shipped icons)

| File                              | What it is |
| --------------------------------- | ---------- |
| `Hew-Brand-Sheet.pdf`             | The brand sheet itself (v1, locked) |
| `hew-mark-terracotta.svg`         | Bare mark, Terracotta stroke — primary |
| `hew-mark-charcoal.svg`           | Bare mark, Charcoal stroke |
| `hew-mark-white.svg`              | Bare mark, white stroke (on dark) |
| `hew-appicon-terracotta.svg`      | App-icon tile, Terracotta (primary, full-bleed) |
| `hew-appicon-charcoal.svg`        | App-icon tile, Charcoal (dark, full-bleed) |
| `hew-appicon-macos.svg`           | macOS app icon (HIG grid: transparent margins, gradient, shadow) |
| `hew-lockup.svg`                  | Mark + "Hew" wordmark (needs Hanken Grotesk) |
| `hew-lockup-outlined.svg`         | Lockup with wordmark as vector outlines (offline) |
| `hew-lockup-outlined-white.svg`   | Outlined lockup, white wordmark (on dark) |
| `png/hew-mark-{512,1024}.png`     | Rasterised mark |
| `png/hew-appicon-{180,512,1024}.png` | Rasterised app icon (full-bleed) |
| `png/hew-appicon-macos-1024.png`  | Rasterised macOS app icon (feeds `icon.icns`) |
| `png/hew-favicon-{32,64}.png`     | Rasterised favicon-size app icon |

## License

Everything in this directory, including the `png/` renders and the brand
sheet, is licensed under [Creative Commons Attribution 4.0
International](LICENSE) (CC BY 4.0), © Kurt Granroth. You may share and adapt
these files for any purpose, including commercially, as long as you give
credit and indicate changes.

This applies to the brand assets only; the rest of the repository stays under
the [AGPL-3.0-only](../LICENSE) with the
[Plugin API Exception](../LICENSE-EXCEPTION). The CC license does not grant
trademark rights: the name "Hew" and its mark may not be used to suggest that
your work is the official Hew or endorsed by it.
