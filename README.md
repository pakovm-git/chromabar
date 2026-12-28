# Chromabar

[![GNOME Extensions Downloads](https://img.shields.io/gnome-extensions/dt/chromabar@pakovm-git?style=flat&logo=gnome&logoColor=white&color=3f86e3)](https://extensions.gnome.org/extension/12528/chromabar/)
[![GitHub License](https://img.shields.io/github/license/pakovm-git/chromabar?style=flat&logo=gplv3&logoColor=white&color=50fa7b)](https://github.com/pakovm-git/chromabar/blob/master/COPYING)
[![Stars](https://img.shields.io/github/stars/pakovm-git/chromabar?style=flat&logo=github&logoColor=white&color=f1fa8c)](https://github.com/pakovm-git/chromabar/stargazers)

**Opinionated style for GNOME’s top bar.**

Draws its colors from its surroundings and fades into transparency, giving your
desktop a sense of more vertical space. When a window is maximized, the panel
turns solid to blend with it, while a subtle separator keeps the top bar distinct.

<img width="498" height="354" alt="Grabación de pantalla desde 2026-12-27 18-32-39" src="https://github.com/user-attachments/assets/d880672d-5b94-434a-b29e-46ef34d97187" />


For **GNOME 48–51 on Wayland**. No appearance settings—just enable it.

Stable release: **2.1.1**. Versions follow [Semantic Versioning](https://semver.org/).
See [the changelog](CHANGELOG.md) for what changed.

## How it behaves

- On the desktop, the panel fades from a wallpaper-matched color to transparency,
  with a 5% lightening or darkening on calm wallpapers. Clearly varied wallpaper
  tops use an 80% neutral base and 20% average wallpaper tint instead. The fade
  stays the same in both cases.
- Fully maximized windows make the primary monitor's panel solid. Only windows
  on the current workspace and panel monitor count; minimized, fullscreen and
  half-tiled windows do not.
- Colors, text and workspace indicators fade gently between states. The thin
  inset separator keeps the panel height and window work area unchanged.
- Overview stays transparent and uses the active theme's foreground colors.
- Static wallpaper changes refresh automatically. Dark/light theme changes
  request a refresh after the theme transition finishes.

## Install

Install from [GNOME Extensions](https://extensions.gnome.org/extension/12528/chromabar/),
or use the GitHub release ZIP below.

Download `chromabar@pakovm-git.shell-extension.zip` from the
[latest release](https://github.com/pakovm-git/chromabar/releases/latest), then run:

```sh
gnome-extensions install --force chromabar@pakovm-git.shell-extension.zip
```

Log out and back in, then enable **Chromabar** in Extensions. Disable the
original **Panel Color Matcher** if it is installed.
Also disable experimental Chromabar copies, including **Chromebar Wallpaer Tint
PR#1 Test**, when using the stable release.

Chromabar has its own UUID and does not overwrite the original.
Other extensions that style or blur the panel may affect the result.

## Color sampling

Chromabar samples the topmost fully maximized normal window directly, at 25%
and 75% of the monitor width just below the panel. Floating windows cannot
contribute their pixels, even when they cover both sample points. With no
maximized window, it captures GNOME's rendered wallpaper independently of
covering windows. Calm wallpapers retain the original two-point color selection.
For wallpaper only, a 48 by 4 grid covers the full width behind the panel and
eight logical pixels below it. The grid averages small regions to ignore fine
detail. When at least a third of its cells are more than 90 RGB units from the
strip average, the panel uses that average as a 20% tint over `#f0f0f0` for light
strips or `#000000` for dark strips. A single vivid color, small outliers and
moderate variation keep the full-color treatment. The cutoff is conservative;
wallpapers with unusual color distributions can still produce imperfect matches.
Neutral tint replaces the 5% adjustment; it is not an extra transparency layer.
Text follows the resulting light or dark panel color. The fade still exposes
wallpaper behind the text, so this is not a contrast guarantee. Maximized-window
sampling and Overview behavior are unchanged.

The selected window's redraws refresh its color at most ten times per second,
including changes inside an application without a focus or window-state change.
Updates coalesce without being postponed by continuous animation. There is no
idle polling. Background, text and workspace indicators retain their 260 ms fades.
Samples use the main client surface, excluding separate dialogs and compositor
dimming. Menus painted into the application's own buffer remain part of its content.

During maximize and restore, Chromabar reuses the last sampled color for the
window or wallpaper and verifies it once the scale transition finishes. The
background is painted below the panel so a color change with the same text
contrast leaves panel controls and their active fades alone.

Live/video wallpaper tracking is outside this extension's scope. Native runtime
checks have been run on GNOME 51. The maintainer has also tested GNOME 48,
49, 50 and 51.

## Build and check

Requires GJS, GNOME extension tools and `oxlint`.
No runtime dependencies were added.

```sh
make check
make pack
```

The ZIP is `chromabar@pakovm-git.shell-extension.zip`. `make install` installs
from the checkout. The modules in `tests/` provide native regression checks for
a disposable GNOME session; `tests/windows.js` opens the colored window fixtures.
`tests/overview-fade.js` checks both directions of the Overview fade, quick
reversals and reduced motion for solid and wallpaper backgrounds.
`tests/sampling.js` checks floating-window isolation for maximized and wallpaper
colors, content changes behind an overlapping window, and bounded updates during
continuous redraws. The fixtures expose `dark` and `light` application actions
taking a CSS color string for these checks.

`tests/maximize.js` counts captures and panel label walks over five maximize
and restore cycles in GNOME Shell 51. Run its `run(Main)` with the fixtures
open and animations enabled. To compare with an earlier checkout, use the
same test module and wallpaper in both sessions. Check that all five maximizes
were animated before comparing counts. These counters do not measure FPS.

Workspace backgrounds sliding beneath stationary panel controls are researched
in [the workspace transition note](docs/workspace-transitions-research.md).
That behavior is deferred; sampling still waits for workspace switching to finish.

## Credits and license

A fork of [Panel Color Matcher](https://github.com/otsaloma/panel-color-matcher)
by Osmo Salomaa, maintained by [pakovm-git](https://github.com/pakovm-git).
Licensed under GPL-3.0; see [COPYING](COPYING) and [AUTHORS.md](AUTHORS.md).
