// SPDX-License-Identifier: GPL-2.0-or-later
// Adapted from Overview Seamless Zoom v3 by jguece.
// https://gitlab.com/jguece/overview-seamless-zoom
// Modified for Chromabar: owned helper, distinct GType name and a setter lint correction.
// Chromabar also adds a window-colored strip that follows each workspace background.
// Combined distribution is GPL-3.0; see COPYING and COPYING.seamless-overview.
//
// Overview Seamless Zoom
//
// GNOME Shell's overview zoom animates only the monitor's *work area*
// (the monitor minus the top panel and other struts):
//   - ControlsManagerLayout._computeWorkspacesBoxForState() sizes the
//     workspace "card" at ControlsState.HIDDEN to the work area;
//   - WorkspaceLayout positions window previews relative to the work area;
//   - WorkspaceBackground crops the wallpaper to the work area, in a C
//     vfunc (ShellWorkspaceBackground) with no JS-visible knob.
// As a result, the strip of desktop behind the top panel is excluded from
// the animation and pops in/out abruptly, which is very visible with a
// transparent panel.
//
// This extension makes all three pieces use the full monitor geometry on
// the primary monitor, so the entire desktop, including the strip behind
// the panel, zooms seamlessly in and out of the overview.

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Mtk from 'gi://Mtk';
import St from 'gi://St';
import Meta from 'gi://Meta';
import {isMaximized, panelStyle, topmostMaximized} from './policy.js';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {ControlsState} from 'resource:///org/gnome/shell/ui/overviewControls.js';
import {Workspace, WorkspaceBackground} from 'resource:///org/gnome/shell/ui/workspace.js';

// Keep in sync with src/shell-workspace-background.c
const BACKGROUND_MARGIN = 12;

// The stock WorkspaceBackground delegates allocation to its C base class,
// which offsets and oversizes the wallpaper so that only the work-area crop
// stays visible. A subclass vfunc replaces that C implementation while
// inheriting all of the stock wiring (BackgroundManager, corner-radius
// animation, workareas-changed handling, destroy cleanup).
const SeamlessWorkspaceBackground = GObject.registerClass(
class ChromabarSeamlessWorkspaceBackground extends WorkspaceBackground {
    vfunc_allocate(box) {
        // Same margin interpolation as shell_workspace_background_allocate(),
        // minus the work-area offsets: the background group fills the bin, so
        // the whole monitor's wallpaper maps 1:1 onto the card.
        const {scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
        const [width, height] = box.get_size();

        const scaledHeight =
            Math.max(height - BACKGROUND_MARGIN * 2 * scaleFactor, 0);
        const scaledWidth = height > 0 ? (scaledHeight / height) * width : 0;

        const scaledBox = new Clutter.ActorBox();
        scaledBox.set_origin(
            box.x1 + (width - scaledWidth) / 2,
            box.y1 + (height - scaledHeight) / 2);
        scaledBox.set_size(scaledWidth, scaledHeight);

        const myBox = box.interpolate(scaledBox, this._stateAdjustment.value);

        this.set_allocation(myBox);

        const contentBox = this.get_theme_node().get_content_box(myBox);
        this._bin.allocate(contentBox);
        if (this._strip) {
            this._strip.allocate(contentBox);
            const monitor = Main.layoutManager.monitors[this._monitorIndex];
            this._strip.set_clip(0, 0, contentBox.get_width(),
                contentBox.get_height() * Main.panel.height / monitor.height);
            if (this._stripColor) {
                const radius = this._bgManager.backgroundActor.content.rounded_clip_radius / scaleFactor;
                const style = `background-color: ${this._stripColor}; border-radius: ${radius}px;`;
                if (this._strip.get_style() !== style) this._strip.set_style(style);
            }
            this._positionStrip?.();
        }
        this._positionWindowStrips?.();
    }

    _updateRoundedClipBounds() {
        // Deliberately left unset: with no explicit bounds, Mutter's rounded
        // clip covers the whole content, which here is the full monitor.
    }
});

function patchWorkspace(workspace, getStripColor, mode) {
    const layout = workspace._container.layout_manager;

    // WorkspaceLayout derives the card's aspect ratio and the window
    // previews' start positions from _workarea; serve the full monitor rect
    // instead. The rect is cached because this getter sits in a per-frame
    // path: layoutManager.monitors entries are recreated on any monitor
    // change, so object identity doubles as the invalidation key.
    Object.defineProperty(layout, '_workarea', {
        configurable: true,
        get() {
            const monitor = Main.layoutManager.monitors[this._monitorIndex];
            if (!monitor)
                return Main.layoutManager.getWorkAreaForMonitor(this._monitorIndex);
            if (this._oszMonitor !== monitor) {
                this._oszMonitor = monitor;
                this._oszRect = new Mtk.Rectangle({
                    x: monitor.x,
                    y: monitor.y,
                    width: monitor.width,
                    height: monitor.height,
                });
            }
            return this._oszRect;
        },
        set() {},   // 'workareas-changed' rewrites are irrelevant while patched
    });

    // Swap the work-area-cropped background. Constructing the stock one just
    // to replace it is the unavoidable cost of this seam: WorkspaceBackground
    // is a non-reassignable module binding, so creation can't be intercepted
    // any earlier.
    const seamless = new SeamlessWorkspaceBackground(
        workspace.monitorIndex, layout.stateAdjustment);
    const stock = workspace._background;
    workspace.replace_child(stock, seamless);
    stock.destroy();
    workspace._background = seamless;

    if (mode === 'window-follow') {
        patchWindowStrips(workspace, seamless, getStripColor);
        return;
    }

    const strip = new St.Widget({name: 'chromabar-traveling-strip', reactive: false, visible: false});
    seamless._strip = strip;
    seamless.add_child(strip);
    const adjustment = layout.stateAdjustment;
    const controls = Main.overview._overview.controls;
    const bridge = mode === 'gap-fill' ? new St.Widget({name: 'chromabar-overview-gap-bridge', reactive: false, visible: false}) : null;
    if (bridge) {
        controls.insert_child_below(bridge, controls._searchEntryBin);
        seamless.connect('destroy', () => bridge.destroy());
    }
    seamless._bridge = bridge;
    seamless._positionStrip = () => {
        const progress = adjustment.value;
        strip.opacity = Math.round(255 * Math.max(0, 1 - progress / 0.18));
        if (bridge) {
            const monitor = Main.layoutManager.monitors[workspace.monitorIndex];
            const [parentX, parentY] = controls.get_transformed_position();
            const panelBottom = monitor.y + Main.panel.height;
            bridge.opacity = strip.opacity;
            bridge.visible = strip.visible && progress > 0 && progress < 0.18 &&
                workspace.metaWorkspace === global.workspace_manager.get_active_workspace();
            bridge.allocate(new Clutter.ActorBox({
                x1: monitor.x - parentX, y1: panelBottom - parentY,
                x2: monitor.x + monitor.width - parentX,
                y2: Math.max(panelBottom, strip.get_transformed_position()[1]) - parentY,
            }));
        }
    };
    adjustment.connectObject('notify::value', () => seamless.queue_relayout(), seamless);
    let destroyed = false;
    strip.connect('destroy', () => { destroyed = true; });
    const sync = () => {
        const windows = global.display.sort_windows_by_stacking(workspace.metaWorkspace?.list_windows() ?? [])
            .filter(window => window.get_window_type() === Meta.WindowType.NORMAL);
        const window = topmostMaximized(windows, workspace.metaWorkspace, workspace.monitorIndex);
        if (window === seamless._stripWindow) return;
        seamless._stripWindow?.disconnectObject(seamless);
        seamless._stripWindow = window;
        seamless._stripColor = null;
        strip.hide();
        bridge?.hide();
        if (!window) return;
        window.connectObject('notify::maximized-horizontally', sync,
            'notify::maximized-vertically', sync, 'notify::minimized', sync,
            'notify::fullscreen', sync, seamless);
        getStripColor(window, strip).then(color => {
            if (destroyed || seamless._stripWindow !== window || !color) return;
            seamless._stripColor = `rgb(${color.r}, ${color.g}, ${color.b})`;
            bridge?.set_style(`background-color: ${seamless._stripColor};`);
            seamless.queue_relayout();
            strip.show();
        }).catch(error => console.error('Chromabar traveling strip sampling failed:', error));
    };
    global.display.connectObject('restacked', sync,
        'window-entered-monitor', sync, 'window-left-monitor', sync, seamless);
    global.window_manager.connectObject('size-changed', (_manager, actor) => {
        if (actor.meta_window !== seamless._stripWindow) return;
        seamless._stripWindow.disconnectObject(seamless);
        seamless._stripWindow = null;
        sync();
    }, seamless);
    workspace.metaWorkspace?.connectObject('window-added', sync, 'window-removed', sync, seamless);
    sync();
}

function patchWindowStrips(workspace, background, getStripColor) {
    const strips = new Map();
    const watched = new Set();
    background._windowStrips = strips;
    const adjustment = workspace._container.layout_manager.stateAdjustment;
    const addStrip = window => {
        const barWidth = window.get_frame_rect().width;
        const barHeight = Main.panel.height;
        const strip = new St.Widget({name: 'chromabar-traveling-strip', reactive: false, visible: false,
            width: barWidth, height: barHeight});
        // The preview layout requires fixed coordinates for non-window children.
        strip.set_position(0, 0);
        strip.set_pivot_point(0, 1);
        strips.set(window, strip);
        strip.connect('destroy', () => {
            if (strips.get(window) === strip) strips.delete(window);
        });
        let preview = null;
        let container = null;
        const setPreview = actor => {
            if (actor === preview) return;
            preview?.disconnectObject(strip);
            container?.disconnectObject(strip);
            preview = actor;
            container = actor?.window_container ?? null;
            if (!actor) return;
            strip.get_parent()?.remove_child(strip);
            container.add_child(strip);
            strip.set_position(0, 0);
            strip.fixed_position_set = true;
            const clear = () => {
                if (preview !== actor) return;
                preview = container = null;
                strip.opacity = 0;
                strip.get_parent()?.remove_child(strip);
                background.queue_relayout();
            };
            for (const source of [preview, container])
                source.connectObject('destroy', clear, 'notify::allocation', position,
                    'notify::scale-x', position, 'notify::scale-y', position, strip);
        };
        const position = () => {
            // GNOME replaces preview actors when a window moves between workspaces.
            setPreview(workspace._container.get_children().find(actor => actor.metaWindow === window) ?? null);
            strip.opacity = 0;
            if (!container || !strip._color) return;
            const bounds = preview.boundingBox;
            const frame = window.get_frame_rect();
            const previewScale = container.get_allocation_box().get_width() / bounds.width;
            const x = (frame.x - bounds.x) * previewScale;
            const y = (frame.y - bounds.y) * previewScale;
            const width = frame.width * previewScale;
            if (![x, y, width].every(Number.isFinite) || width <= 0) return;
            const height = Main.panel.height * previewScale * (1 - adjustment.value);
            strip.translation_x = x;
            strip.translation_y = y - barHeight;
            strip.scale_x = width / barWidth;
            strip.scale_y = height / barHeight;
            strip.opacity = height > 0 ? 255 : 0;
        };
        strip._position = position;
        getStripColor(window, strip).then(color => {
            if (strips.get(window) !== strip || !color) return;
            strip._color = color;
            strip.set_style(panelStyle(color, true).background +
                ' transition-duration: 0ms; border-radius: 0px; box-shadow: inset 0 -0.5px 0 0 rgba(0, 0, 0, 0.05);');
            strip.show();
            background.queue_relayout();
        }).catch(error => console.error('Chromabar traveling strip sampling failed:', error));
    };
    const sync = () => {
        const candidates = global.display.sort_windows_by_stacking(workspace.metaWorkspace?.list_windows() ?? [])
            .filter(window => window.get_window_type() === Meta.WindowType.NORMAL);
        for (const window of watched) {
            if (candidates.includes(window)) continue;
            window.disconnectObject(background);
            watched.delete(window);
        }
        for (const window of candidates) {
            if (watched.has(window)) continue;
            watched.add(window);
            window.connectObject('notify::maximized-horizontally', sync,
                'notify::maximized-vertically', sync, 'notify::minimized', sync,
                'notify::fullscreen', sync, background);
        }
        const windows = candidates.filter(window => isMaximized(window, workspace.metaWorkspace, workspace.monitorIndex));
        for (const [window, strip] of strips) {
            if (windows.includes(window)) continue;
            strips.delete(window);
            strip.destroy();
        }
        for (const window of windows) {
            if (!strips.has(window)) addStrip(window);
            const strip = strips.get(window);
            strip._position();
            strip.get_parent()?.set_child_above_sibling(strip, null);
        }
        background.queue_relayout();
    };
    background._positionWindowStrips = () => {
        for (const strip of strips.values()) {
            strip.allocate_preferred_size(0, 0);
            strip._position();
        }
    };
    background.connect('destroy', () => {
        for (const strip of strips.values()) strip.destroy();
        strips.clear();
        watched.clear();
    });
    adjustment.connectObject('notify::value', () => background.queue_relayout(), background);
    workspace._container.connectObject('child-added', sync, 'child-removed', sync, background);
    global.display.connectObject('restacked', sync,
        'window-entered-monitor', sync, 'window-left-monitor', sync, background);
    global.window_manager.connectObject('size-changed', (_manager, actor) => {
        const window = actor.meta_window;
        const strip = strips.get(window);
        if (strip) {
            strips.delete(window);
            strip.destroy();
        }
        sync();
    }, background);
    workspace.metaWorkspace?.connectObject('window-added', sync, 'window-removed', sync, background);
    sync();
}

function restoreWorkspace(workspace) {
    const layout = workspace._container.layout_manager;

    if (Object.getOwnPropertyDescriptor(layout, '_workarea')?.get) {
        delete layout._workarea;
        delete layout._oszMonitor;
        delete layout._oszRect;
        layout._workarea =
            Main.layoutManager.getWorkAreaForMonitor(layout._monitorIndex);
        // The cached window slots were computed against the monitor rect
        layout._needsLayout = true;
        layout.layout_changed();
    }

    if (workspace._background instanceof SeamlessWorkspaceBackground) {
        const stock = new WorkspaceBackground(
            workspace.monitorIndex, layout.stateAdjustment);
        const seamless = workspace._background;
        workspace.replace_child(seamless, stock);
        seamless.destroy();
        workspace._background = stock;
    }
}

function forEachLiveWorkspace(callback) {
    const display = Main.overview._overview.controls._workspacesDisplay;
    for (const view of display._workspacesViews ?? []) {
        // A view is either a WorkspacesView or a SecondaryMonitorDisplay
        // wrapping a WorkspacesView (_workspaces) or an ExtraWorkspaceView
        // (_workspace); only primary workspaces are ever patched, and
        // restoreWorkspace() no-ops on unpatched ones.
        const inner = view._workspacesView ?? view;
        const workspaces =
            inner._workspaces ?? (inner._workspace ? [inner._workspace] : []);
        workspaces.forEach(callback);
    }
}

export default class SeamlessOverview {
    constructor(getStripColor, mode) {
        this._getStripColor = getStripColor;
        this._mode = mode;
    }

    getWindowStrip(window) {
        let strip = null;
        forEachLiveWorkspace(workspace => {
            if (workspace.metaWorkspace === global.workspace_manager.get_active_workspace())
                strip = workspace._background._windowStrips?.get(window) ?? strip;
        });
        return strip;
    }

    enable() {
        this._overviewHiddenId = 0;
        this._controlsLayout = null;
        this._gate = null;

        // Applying the patches while the overview is open would mix patched
        // and unpatched geometry mid-animation, so wait for a real close.
        // An interrupted hide (Super pressed again while closing) also emits
        // 'hidden', but with _shown still set and the views still alive, so
        // keep waiting in that case.
        if (Main.overview.visible) {
            this._overviewHiddenId = Main.overview.connect('hidden', () => {
                if (Main.overview._shown)
                    return;
                Main.overview.disconnect(this._overviewHiddenId);
                this._overviewHiddenId = 0;
                this._applyPatches();
            });
        } else {
            this._applyPatches();
        }
    }

    disable() {
        if (this._overviewHiddenId) {
            Main.overview.disconnect(this._overviewHiddenId);
            this._overviewHiddenId = 0;
        }

        // Neutralize the wrappers before restoring: stashed references to
        // them held by other extensions cannot be retracted, so they become
        // inert pass-throughs instead. (this._gate is null when disable()
        // runs before the deferred _applyPatches() ever did; each cleanup
        // step below likewise no-ops on state that was never installed.)
        if (this._gate)
            this._gate.active = false;

        // Removing the accessor uncovers the prototype method; if anything
        // beyond our own baseline was layered in (before or after us),
        // reinstate the latest `inner` as the plain own property those
        // extensions expect to find and restore later.
        if (this._controlsLayout) {
            const inner = this._computeGetInner();
            delete this._controlsLayout._computeWorkspacesBoxForState;
            if (this._computeBaselineWasOwn || inner !== this._computeBaseline)
                this._controlsLayout._computeWorkspacesBoxForState = inner;
        }

        if (Workspace.prototype._init === this._initPatch)
            Workspace.prototype._init = this._origInit;

        // Live workspaces exist if the overview is open right now; restore
        // them in place so the rest of that overview session is fully stock.
        forEachLiveWorkspace(restoreWorkspace);

        this._controlsLayout = null;
        this._computeGetInner = null;
        this._computeBaseline = null;
        this._origInit = null;
        this._initPatch = null;
        this._gate = null;
    }

    _applyPatches() {
        const gate = {active: true};
        this._gate = gate;

        // 1. At ControlsState.HIDDEN the workspace card must cover the whole
        // primary monitor, not just its work area.
        //
        // The method is installed as an accessor rather than a plain
        // assignment: extensions like Just Perfection reassign this instance
        // property from scratch whenever one of their overview tweaks
        // changes (e.g. re-showing the hidden search entry when the user
        // types), which would silently drop a plain wrapper out of the
        // chain. With the accessor, their new wrapper lands in `inner` and
        // ours stays outermost.
        //
        // `baseline` (the method reachable when we enabled) serves two
        // fallbacks: re-entrancy, when another extension enabled after us
        // stashed OUR wrapper as its "original" and calls back into it from
        // inside `inner`; and the inert state, after our disable, for
        // stashed references we cannot retract.
        const controlsLayout = Main.overview._overview.controls.layout_manager;
        const baseline = controlsLayout._computeWorkspacesBoxForState;
        const baselineWasOwn = !!Object.getOwnPropertyDescriptor(
            controlsLayout, '_computeWorkspacesBoxForState');
        let inner = baseline;
        let entered = false;

        const computePatch = function (state, ...args) {
            if (!gate.active || entered)
                return baseline.call(this, state, ...args);
            entered = true;
            try {
                const box = inner.call(this, state, ...args);
                if (state === ControlsState.HIDDEN) {
                    const monitor = Main.layoutManager.primaryMonitor;
                    if (monitor) {
                        const workArea =
                            Main.layoutManager.getWorkAreaForMonitor(monitor.index);
                        box.set_origin(
                            box.x1 - (workArea.x - monitor.x),
                            box.y1 - (workArea.y - monitor.y));
                        box.set_size(monitor.width, monitor.height);
                    }
                }
                return box;
            } finally {
                entered = false;
            }
        };

        Object.defineProperty(controlsLayout, '_computeWorkspacesBoxForState', {
            configurable: true,
            get: () => computePatch,
            set: value => { inner = value; },
        });
        this._controlsLayout = controlsLayout;
        this._computeGetInner = () => inner;
        this._computeBaseline = baseline;
        this._computeBaselineWasOwn = baselineWasOwn;

        // 2. Patch every newly created primary-monitor Workspace (the
        // overview recreates its workspaces on each show); primary-ness is
        // decided once, at creation, consistently for geometry and
        // background.
        const origInit = Workspace.prototype._init;
        const getStripColor = this._getStripColor;
        const mode = this._mode;
        const initPatch = function (metaWorkspace, monitorIndex, overviewAdjustment) {
            origInit.call(this, metaWorkspace, monitorIndex, overviewAdjustment);
            if (gate.active && monitorIndex === Main.layoutManager.primaryIndex)
                patchWorkspace(this, getStripColor, mode);
        };
        Workspace.prototype._init = initPatch;
        this._origInit = origInit;
        this._initPatch = initPatch;
    }
}
