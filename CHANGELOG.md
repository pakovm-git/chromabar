# Changelog

## Unreleased

- Add native live backdrop blur with a vertical fade mask, retaining blur without
  color tint in Overview and following the Shell theme foreground.
- Use 60% neutral gray or black plus 30% average wallpaper color for every
  wallpaper, with a 30%-to-clear color gradient and no busy-wallpaper detector.
- Integrate Overview Seamless Zoom by jguece, preserving its GPL-2.0-or-later
  attribution and distributing the combined work under GPLv3.
- Give every maximized window a square, color-matched bar that follows its preview,
  shrinks to zero height in Overview, and grows back when a window is selected.
- Preserve the thin inset separator, correct color restoration across workspaces,
  gesture reversals and reduced-motion behavior.
- Prepare window colors before touchpad entry and synchronize the handoff with
  the first painted Overview scene, using a window-aligned first-paint cover.
- Prevent window-shadow blur feedback by recapturing only after a complete panel
  redraw, without continuous idle repainting.

## 2.1.1 — 2026-12-28

### Fixed

- Declare GNOME Shell 48 support in the extension metadata, alongside 49, 50 and 51, following the maintainer's testing on all four versions.
- Update the compatibility documentation. Runtime behavior is unchanged from 2.1.0.

## 2.1.0 — 2026-12-28

### Added

- Adaptive wallpaper tinting: clearly varied wallpaper tops use a 20% average wallpaper tint over a light or dark neutral base. Calm wallpapers keep their full-color treatment and the existing fade to transparency.

### Changed

- Reuse cached colors during maximize and restore, then sample after the resize animation finishes.
- Update the panel background independently of panel controls, preserving active text fades when foreground contrast stays the same. Thanks to [JLex11's contribution in PR #1](https://github.com/pakovm-git/chromabar/pull/1).

### Fixed

- Restore the 260 ms background fade when entering and leaving Overview, respecting reduced motion.
- Preserve the wallpaper tint analysis while sampling maximized windows so restoring a window does not briefly show an untinted panel.

This backward-compatible feature release follows [Semantic Versioning](https://semver.org/). Native runtime checks cover GNOME Shell 51.2 / Wayland; GNOME 49/50 have not been runtime-tested.

## 2.0.0 — 2026-12-27

- Floating windows and compositor dimming no longer affect panel colors.
- Panel colors refresh automatically when the topmost maximized window redraws, including changes inside an application without a focus change.
- Workspaces without a qualifying maximized window match the wallpaper independently of overlapping windows.
- Preserve the desktop gradient, solid maximized style, 260 ms fades, thin inset separator, and transparent Overview.

This release keeps the stable `chromabar@pakovm-git` identity. Disable experimental Chromabar copies before enabling it. The workspace-slide prototype is excluded.

Native checks run on GNOME Shell 51.2 / Wayland. GNOME 49/50 runtime compatibility and sustained performance have not been verified.

## 1.0.0 — 2026-12-27

Initial Chromabar release, with an opinionated desktop gradient, maximized-window matching, gentle color and text fades, wallpaper/theme refresh, and transparent Overview.
