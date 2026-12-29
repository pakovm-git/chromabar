# Chromabar Fade Blur Test

Fixed radius 8 blur fading smoothly from full strength at the top to clear at the bottom.

Based on the live blur prototype at `e4a76aa`. GNOME 48–51, Wayland only.
Every wallpaper uses 60% light gray (`#f0f0f0`) or black plus 30% of the
average color of its top strip. The weights are literal and are not normalized.
The desktop color gradient starts at 30% opacity and fades to clear.
Overview fades out the color tint and retains only the blur.
There is no busy-wallpaper detector.
Overview text, icons and workspace indicators follow the Shell theme.
Maximized windows retain their opaque panel outside Overview.

## Compare

Install with `make install` or `gnome-extensions install chromabar-blur-fade-test@pakovm-git.shell-extension.zip`.
Log out and back in if GNOME has not discovered the new extension.
Enable only one Chromabar variant at a time; all variants affect the same panel.
The stable release and original live blur test remain separate installations.

## Checks

`make check` runs lint and policy checks. `make pack` builds the package.
Run `tests/live-blur.js`, `tests/progressive-blur.js` and `tests/overview-fade.js`
in a disposable Wayland Shell session with this extension enabled.

Validated in an isolated GNOME Shell 51.2 Wayland session: rendered blur pixels,
stronger top and clear bottom, live backdrop changes, panel height and work area,
Overview fades and reversals, reduced motion, and three disable/re-enable cycles.
The blur reuses its last clean output during partial redraws and requests a complete
panel redraw before recapturing, so stale framebuffer pixels cannot feed back into it.
`tests/blur-motion.js` reads the cached blur without forcing stage screenshots and
checks that captures stop while idle. Run `tests/shadow-window.js` before
`tests/blur-shadow.js` to check real window shadows against a clean-redraw reference.
The shadow regression fails on the previous renderer and passes with this fix.
The maintainer confirmed this build works on GNOME 48 after adding it to the metadata.
GNOME 49/50, fractional scaling and GPU performance have not been tested for these builds.
