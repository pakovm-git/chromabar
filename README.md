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

**Master contains unreleased live blur and seamless Overview changes.**
The latest published release remains **2.1.1**. Versions follow [Semantic Versioning](https://semver.org/).
See [the changelog](CHANGELOG.md) for what changed.

## How it behaves

- The desktop panel uses live backdrop blur, strongest at the top and fading to
  clear at the bottom, with a wallpaper-matched color gradient above it.
- Every wallpaper uses 60% light gray (`#f0f0f0`) or black plus 30% average
  wallpaper color. The weights are literal. The color gradient starts at 30%
  opacity and fades to clear; there is no busy-wallpaper detector.
- Fully maximized windows make the primary monitor's panel solid. Only windows
  on that monitor count; minimized, fullscreen and half-tiled windows do not.
- Each maximized window carries its own square, color-matched bar into Overview.
  The bar shrinks to zero height as Overview opens and grows back on exit,
  including when selecting a different window or workspace.
- The thin inset separator adds no panel height or window work-area space.
  Gesture reversals and reduced motion preserve the same final appearance.
- Overview keeps only the blur on the fixed panel and uses the Shell theme's
  foreground colors. Touchpad entry hands the original panel over after the
  first painted scene, with its cover aligned to the moving window bar.
- Wallpaper and theme changes refresh automatically. Static frames do not cause
  continuous blur repainting.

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
covering windows. A 48 by 4 grid averages the top wallpaper strip for the uniform
neutral-and-wallpaper mixture. Window colors are prepared before Overview can
reveal otherwise unfocused windows.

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
`tests/gesture-panel-handoff.js` and `tests/panel-paint-probe.js` check actual
painted panel pixels, including a preview arriving one paint late, matching
first-paint geometry, gesture cancellation and pending-callback cleanup.
`tests/all-window-strips.js`, `tests/window-strip-join.js` and
`tests/switch-maximized-window.js` cover window colors, separators and selection
across workspaces. `tests/live-blur.js`, `tests/blur-motion.js` and
`tests/blur-shadow.js` cover backdrop pixels, idle captures and window shadows.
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
The seamless Overview geometry adapts [Overview Seamless Zoom](https://gitlab.com/jguece/overview-seamless-zoom)
by jguece, under GPL-2.0-or-later. The combined extension is distributed under
GPL-3.0; see [COPYING](COPYING), [COPYING.seamless-overview](COPYING.seamless-overview)
and [AUTHORS.md](AUTHORS.md).
