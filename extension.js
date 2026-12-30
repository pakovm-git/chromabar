// -*- coding: utf-8-unix -*-

import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {chooseColor, isMaximized, panelStyle, topmostMaximized} from './policy.js';
import {createBlurActor} from './blur.js';
import SeamlessOverview from './seamlessOverview.js';

const CaptureEffect = GObject.registerClass(class ChromabarStableCaptureEffect extends Clutter.OffscreenEffect {
    vfunc_paint_target(node) {
        // Keep the offscreen render in the paint tree without showing it on the desktop.
        const pipeline = this.get_pipeline();
        pipeline.set_color(new Cogl.Color({red: 0, green: 0, blue: 0, alpha: 0}));
        const target = Clutter.PipelineNode.new(pipeline);
        target.add_rectangle(new Clutter.ActorBox({x1: 0, y1: 0, x2: 1, y2: 1}));
        node.add_child(target);
    }
});

export default class Chromabar extends Extension {
    enable() {
        this._revision = (this._revision ?? 0) + 1;
        this._updateTimeout = 0;
        this._themeTimeout = 0;
        this._panelHandoffId = 0;
        this._panelHandoffPositionId = 0;
        this._sampling = null;
        this._updatePending = false;
        this._sourceWindow = null;
        this._captureActor = null;
        this._color = null;
        this._windows = new Set();
        this._textFades = new Set();
        this._background = this._foreground = null;
        this._createBackground();
        this._windowColors = new WeakMap();
        this._warmingWindows = new WeakSet();
        this._backgroundColor = null;
        this._resizeActor = null;
        global.display.connectObject(
            'notify::focus-window', () => this._queueUpdate(),
            'restacked', () => this._queueUpdate(),
            'window-entered-monitor', () => this._queueUpdate(),
            'window-left-monitor', () => this._queueUpdate(),
            'window-created', (_display, window) => this._watchWindow(window), this);
        global.window_manager.connectObject(
            'map', (_manager, actor) => this._watchActor(actor),
            'destroy', () => this._queueUpdate(),
            'minimize', () => this._queueUpdate(),
            'size-changed', (_manager, actor) => {
                this._resizeActor = actor;
                this._queueUpdate();
            },
            'switch-workspace', () => this._queueUpdate(),
            'unminimize', () => this._queueUpdate(), this);
        global.workspace_manager.connectObject('active-workspace-changed', () => this._queueUpdate(), this);
        Main.layoutManager.connectObject('monitors-changed', () => this._queueUpdate(), this);
        St.Settings.get().connectObject('notify::color-scheme', () => {
            if (this._themeTimeout) GLib.source_remove(this._themeTimeout);
            // GNOME's screen transition has a 250 ms delay and a 500 ms fade.
            this._themeTimeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 750, () => {
                this._themeTimeout = 0;
                this._queueUpdate();
                return GLib.SOURCE_REMOVE;
            });
        }, this);
        Main.layoutManager._backgroundGroup.connectObject('child-removed', () => this._queueUpdate(), this);
        const followWindow = this.metadata['overview-strip-mode'] === 'window-follow';
        Main.overview.connectObject(
            'showing', () => {
                this._stopTextFades();
                this._setForeground(null);
                this._queueUpdate();
                if (followWindow) {
                    this._handoffPanel();
                } else {
                    this._backgroundActor.ease({opacity: 0, duration: 260,
                        mode: Clutter.AnimationMode.EASE_OUT_QUAD});
                }
            },
            'hiding', () => {
                if (!followWindow) this._backgroundActor.ease({opacity: 255, duration: 260,
                    mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            },
            'hidden', () => {
                if (followWindow && !Main.overview._shown) {
                    this._cancelPanelHandoff();
                    // Hand the same opaque color back when GNOME removes its workspace card.
                    this._backgroundActor.remove_transition('opacity');
                    this._backgroundActor.opacity = 255;
                }
                this._queueUpdate();
            }, this);
        Main.panel.add_style_class_name('chromabar');
        for (const actor of global.get_window_actors()) {
            this._watchWindow(actor.meta_window);
            this._watchActor(actor);
        }
        this._queueUpdate();
        this._seamlessOverview = new SeamlessOverview(async (window, owner) => {
            const cached = this._windowColors.get(window);
            if (cached) return cached;
            const colors = await this._sampleWindow(window, owner);
            if (!colors) return null;
            const color = chooseColor(...colors);
            this._windowColors?.set(window, color);
            return color;
        }, this.metadata['overview-strip-mode']);
        this._seamlessOverview.enable();
    }

    disable() {
        this._cancelPanelHandoff();
        this._seamlessOverview?.disable();
        this._seamlessOverview = null;
        this._revision++;
        this._sampling = null;
        this._updatePending = false;
        this._sourceWindow = null;
        this._captureActor?.destroy();
        this._captureActor = null;
        this._stopTextFades();
        if (this._updateTimeout) GLib.source_remove(this._updateTimeout);
        if (this._themeTimeout) GLib.source_remove(this._themeTimeout);
        this._updateTimeout = this._themeTimeout = 0;
        for (const actor of global.get_window_actors()) actor.disconnectObject(this);
        for (const window of this._windows) window.disconnectObject(this);
        this._windows.clear();
        for (const object of [global.display, global.window_manager, global.workspace_manager,
            Main.layoutManager, Main.layoutManager._backgroundGroup, Main.overview, St.Settings.get()])
            object.disconnectObject(this);
        this._setForeground(null);
        this._backgroundGroup.destroy();
        this._backgroundGroup = this._backgroundActor = this._blurActor = null;
        Main.panel.remove_style_class_name('chromabar');
        this._background = this._color = null;
        this._windowColors = this._backgroundColor = null;
        this._warmingWindows = null;
        this._resizeActor = null;
    }

    _cancelPanelHandoff() {
        for (const key of ['_panelHandoffId', '_panelHandoffPositionId']) {
            if (this[key]) global.stage.disconnect(this[key]);
            this[key] = 0;
        }
        if (!this._backgroundActor) return;
        this._backgroundActor.translation_x = this._backgroundActor.translation_y = 0;
        this._backgroundActor.set_scale(1, 1);
    }

    _handoffPanel() {
        this._cancelPanelHandoff();
        this._backgroundActor.remove_transition('opacity');
        if (!this._sourceWindow || !Main.overview._overview.controls._stateAdjustment.gestureInProgress) {
            this._backgroundActor.opacity = 0;
            return;
        }
        // Keep the desktop covered until the first gesture scene has actually painted.
        this._panelHandoffPositionId = global.stage.connect('before-paint', () => {
            const strip = this._seamlessOverview.getWindowStrip(this._sourceWindow);
            if (!strip) return;
            const [x, y] = strip.get_transformed_position();
            const [width, height] = strip.get_transformed_size();
            const [parentX, parentY] = this._backgroundGroup.get_transformed_position();
            const [baseWidth, baseHeight] = this._backgroundActor.get_allocation_box().get_size();
            if (![x, y, width, height].every(Number.isFinite) || width <= 0 || !baseWidth || !baseHeight) return;
            this._backgroundActor.translation_x = x - parentX - this._backgroundActor.x;
            this._backgroundActor.translation_y = y - parentY - this._backgroundActor.y;
            this._backgroundActor.set_scale(width / baseWidth, height / baseHeight);
            if (height <= 0) this._backgroundActor.opacity = 0;
        });
        this._panelHandoffId = global.stage.connect('after-paint', () => {
            this._cancelPanelHandoff();
            if (Main.overview.visible) this._backgroundActor.opacity = 0;
        });
    }

    _watchWindow(window) {
        if (this._windows.has(window)) return;
        this._windows.add(window);
        window.connectObject(
            'notify::maximized-horizontally', () => this._queueUpdate(),
            'notify::maximized-vertically', () => this._queueUpdate(),
            'notify::minimized', () => this._queueUpdate(),
            'workspace-changed', () => this._queueUpdate(),
            'unmanaged', () => {
                window.disconnectObject(this);
                this._windows.delete(window);
                this._queueUpdate();
            }, this);
        this._queueUpdate();
    }

    _watchActor(actor) {
        actor.disconnectObject(this);
        actor.connectObject(
            'transitions-completed', () => this._queueUpdate(),
            'effects-completed', () => this._queueUpdate(),
            'first-frame', () => this._queueUpdate(),
            'damaged', () => {
                if (actor.meta_window === this._sourceWindow) this._queueUpdate(true);
            }, this);
        this._queueUpdate();
    }

    _hasMaximizedWindow() {
        return Boolean(this._maximizedWindow());
    }

    _maximizedWindow() {
        if (Main.overview.visible && this.metadata['overview-strip-mode'] !== 'window-follow') return null;
        const workspace = global.workspace_manager.get_active_workspace();
        const windows = global.display.sort_windows_by_stacking(workspace.list_windows())
            .filter(window => window.get_window_type() === Meta.WindowType.NORMAL);
        return topmostMaximized(windows, workspace, Main.layoutManager.primaryIndex);
    }

    _queueUpdate(contentOnly = false) {
        if (!contentOnly) {
            this._revision++;
            this._captureActor?.destroy();
            this._captureActor = null;
            if (this.metadata['overview-strip-mode'] === 'window-follow') this._warmWindowColors();
            const window = this._maximizedWindow();
            this._blurActor.visible = Main.overview.visible || !window;
            if (window !== this._sourceWindow) {
                this._sourceWindow = window;
                // Reuse the last known color immediately, then verify it after the effect.
                const cached = window ? this._windowColors.get(window) : this._backgroundColor;
                this._color = cached ?? this._color;
                if (this._color) this._applyStyle(panelStyle(this._color, Boolean(window)));
            }
        }
        if (this._sampling) {
            this._updatePending = true;
            return;
        }
        if (this._updateTimeout) return;
        this._updateTimeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
            this._updateTimeout = 0;
            this._updatePending = false;
            const revision = this._revision;
            const pending = this._update().catch(error => {
                if (revision === this._revision) console.error('Chromabar color sampling failed:', error);
            }).finally(() => {
                if (this._sampling !== pending) return;
                this._sampling = null;
                if (this._updatePending) this._queueUpdate(true);
            });
            this._sampling = pending;
            return GLib.SOURCE_REMOVE;
        });
    }

    _warmWindowColors() {
        const cache = this._windowColors;
        const pending = this._warmingWindows;
        for (const window of this._windows) {
            if (cache.has(window) || pending.has(window) || window.get_window_type() !== Meta.WindowType.NORMAL ||
                !isMaximized(window, window.get_workspace(), Main.layoutManager.primaryIndex)) continue;
            const actor = window.get_compositor_private();
            if (!actor || actor.is_destroyed() || Main.wm._resizing?.has(actor) ||
                actor.get_transition('scale-x') || actor.get_transition('scale-y')) continue;
            pending.add(window);
            // A touchpad swipe can reveal an unfocused window before the first color capture finishes.
            this._sampleWindow(window, this._backgroundActor).then(colors => {
                if (colors && this._windowColors === cache) cache.set(window, chooseColor(...colors));
            }).catch(error => console.error('Chromabar window color sampling failed:', error))
                .finally(() => pending.delete(window));
        }
    }

    async _sampleColor(x, y, texture) {
        const stream = Gio.MemoryOutputStream.new_resizable();
        try {
            const pixbuf = await Shell.Screenshot.composite_to_stream(
                texture, Math.floor(x), Math.floor(y), 1, 1, 1, null, 0, 0, 1, stream);
            const pixels = pixbuf.get_pixels();
            return {r: pixels[0], g: pixels[1], b: pixels[2]};
        } finally {
            stream.close(null);
        }
    }

    async _sampleWindow(window, owner = null) {
        const actor = window.get_compositor_private();
        if (!actor || actor.is_destroyed()) return null;
        const content = actor.get_texture();
        if (!content) return null;
        const monitor = Main.layoutManager.primaryMonitor;
        const left = monitor.x + Math.floor(monitor.width * 0.25);
        const right = monitor.x + Math.floor(monitor.width * 0.75);
        const bounds = window.get_buffer_rect();
        // Overview may request the color before the client commits its maximized buffer.
        if (owner && (bounds.y > monitor.y + Main.panel.height + 3 ||
            bounds.x > left || bounds.x + bounds.width <= right ||
            actor.width !== bounds.width || actor.height !== bounds.height)) return null;
        const strip = new Clutter.Actor({width: right - left + 1, height: 1,
            clip_to_allocation: true, color_state: global.stage.get_color_state()});
        // Read client content without the actor's resize transforms or modal-dialog dimming.
        strip.add_child(new Clutter.Actor({content, width: bounds.width, height: bounds.height,
            x: bounds.x - left, y: bounds.y - monitor.y - Main.panel.height - 3,
            color_state: actor.get_color_state()}));
        return this._sampleActor(strip, [0, right - left], 0, false, owner);
    }

    async _sampleBackground() {
        const source = Main.layoutManager._bgManagers
            .find(manager => manager._monitorIndex === Main.layoutManager.primaryIndex)?.backgroundActor;
        if (!source) return null;
        const monitor = Main.layoutManager.primaryMonitor;
        const background = new Meta.BackgroundActor({meta_display: global.display,
            monitor: Main.layoutManager.primaryIndex});
        background.content.set({background: source.content.background, brightness: source.content.brightness,
            vignette: source.content.vignette, vignette_sharpness: source.content.vignette_sharpness});
        background.set_size(monitor.width, monitor.height);
        return this._sampleActor(background, [], 0, true);
    }

    async _sampleWallpaper(texture, scale) {
        const monitor = Main.layoutManager.primaryMonitor;
        const stream = Gio.MemoryOutputStream.new_resizable();
        try {
            const strip = await Shell.Screenshot.composite_to_stream(texture, 2 * scale, 2 * scale,
                monitor.width * scale, Math.min(monitor.height, Main.panel.height + 8) * scale,
                1, null, 0, 0, 1, stream);
            // Downsample the top strip before averaging its color.
            const grid = strip.scale_simple(48, 4, GdkPixbuf.InterpType.BILINEAR);
            const averaged = grid.get_pixels();
            const samples = [];
            for (let row = 0; row < grid.height; row++) {
                for (let column = 0; column < grid.width; column++) {
                    const offset = row * grid.rowstride + column * grid.n_channels;
                    samples.push({r: averaged[offset], g: averaged[offset + 1], b: averaged[offset + 2]});
                }
            }
            return Object.fromEntries(['r', 'g', 'b'].map(key =>
                [key, samples.reduce((sum, color) => sum + color[key], 0) / samples.length]));
        } finally {
            stream.close(null);
        }
    }

    async _sampleActor(source, xs, y, sampleWallpaper = false, owner = null) {
        const monitor = Main.layoutManager.primaryMonitor;
        // A parent in the stage color space also converts wide-gamut source pixels.
        const actor = new Clutter.Actor({width: source.width, height: source.height,
            x: monitor.x + 1, y: monitor.y + 1, color_state: global.stage.get_color_state()});
        actor.add_child(source);
        const effect = new CaptureEffect();
        actor.add_effect(effect);
        if (owner) owner.connectObject('destroy', () => actor.destroy(), actor);
        else this._captureActor = actor;
        let destroyed = false;
        try {
            const texture = await new Promise(resolve => {
                actor.connect('destroy', () => {
                    destroyed = true;
                    resolve(null);
                });
                global.stage.connectObject('after-paint', () => {
                    const texture = effect.get_texture();
                    if (!texture) return;
                    global.stage.disconnectObject(actor);
                    resolve(texture);
                }, actor);
                Main.uiGroup.add_child(actor);
            });
            if (!texture) return null;
            const scale = Math.ceil(actor.get_resource_scale());
            // Clutter's offscreen target adds two logical pixels before the content.
            if (sampleWallpaper) return await this._sampleWallpaper(texture, scale);
            return await Promise.all(xs.map(x => this._sampleColor(
                (x + 2) * scale, (y + 2) * scale, texture)));
        } finally {
            if (this._captureActor === actor) this._captureActor = null;
            if (!destroyed) actor.destroy();
        }
    }

    async _update() {
        if (Main.layoutManager.primaryIndex < 0) return;
        // Workspace-transition styling is a separate experiment.
        if (Main.wm._switchInProgress) {
            this._queueUpdate();
            return;
        }
        const revision = this._revision;
        const window = this._sourceWindow;
        // A restore may expose the wallpaper or another maximized window.
        // Check both clients; _watchActor requeues when the transition ends.
        const source = window?.get_compositor_private();
        for (const actor of [this._resizeActor, source]) {
            if (actor && !actor.is_destroyed() &&
                (actor.get_transition('scale-x') || actor.get_transition('scale-y'))) return;
        }
        this._resizeActor = null;
        const result = await (window ? this._sampleWindow(window) : this._sampleBackground());
        if (!result || revision !== this._revision) return;
        const color = window ? chooseColor(...result) : result;
        if (window) this._windowColors.set(window, color);
        else this._backgroundColor = color;
        this._color = color;
        this._applyStyle(panelStyle(color, Boolean(window)));
    }

    *_panelLabels(actor = Main.panel) {
        if (actor instanceof St.Label) yield actor;
        for (const child of actor.get_children()) yield* this._panelLabels(child);
    }

    _stopTextFades() {
        for (const text of this._textFades) text.remove_transition('color');
    }

    _createBackground() {
        // A zero-height sibling follows panelBox without reserving a second
        // row. The panel's own allocator only positions its three status boxes.
        const panel = Main.panel;
        const group = new Meta.BackgroundGroup({
            name: 'chromabar-background-group', width: 0, height: 0, reactive: false,
        });
        // Keep live backdrop blur separate from the tint's Overview opacity fade.
        const blur = createBlurActor();
        const layer = new St.Widget({name: 'chromabar-background', reactive: false,
            visible: false, opacity: Main.overview.visible ? 0 : 255});
        group.add_child(blur);
        group.add_child(layer);
        panel.get_parent().insert_child_below(group, panel);
        this._backgroundGroup = group;
        this._backgroundActor = layer;
        this._blurActor = blur;

        const sync = () => {
            layer.set_size(panel.width, panel.height);
            layer.set_position(panel.x - group.x, panel.y - group.y);
            blur.set_size(panel.width, panel.height);
            blur.set_position(layer.x, layer.y);
        };
        panel.connectObject('notify::allocation', sync, group);
        group.connect('notify::allocation', sync);
        sync();
        for (const key of ['visible', 'opacity', 'translation-x', 'translation-y'])
            panel.bind_property(key, group, key, GObject.BindingFlags.SYNC_CREATE);
    }

    _setBackground(background) {
        this._backgroundActor.set_style(background);
        this._backgroundActor.visible = Boolean(background);
    }

    _setForeground(foreground) {
        if (this._foreground === foreground) return;
        // Replace both contrast classes in one style invalidation.
        const classes = (Main.panel.get_style_class_name() ?? '').split(/\s+/)
            .filter(name => name && name !== this._foreground);
        if (foreground) classes.push(foreground);
        Main.panel.set_style_class_name(classes.join(' '));
        this._foreground = foreground;
    }

    _applyStyle({background, foreground}) {
        if (Main.overview.visible) foreground = null;
        if (this._foreground === foreground) {
            if (background === this._background) return;
            this._setBackground(background);
            this._background = background;
            return;
        }

        const labels = [...this._panelLabels()].map(label => [label,
            this._textFades.has(label.clutter_text) ? label.clutter_text.get_color()
                : label.get_theme_node().get_foreground_color()]);
        this._stopTextFades();
        this._setBackground(background);
        this._background = background;
        this._setForeground(foreground);
        for (const [label, from] of labels) {
            label.ensure_style();
            const to = label.get_theme_node().get_foreground_color();
            if (from.equal(to)) continue;
            const text = label.clutter_text;
            const attributes = text.get_attributes();
            const animated = attributes.copy();
            const iterator = attributes.get_iterator();
            const colors = [Pango.AttrType.FOREGROUND, Pango.AttrType.FOREGROUND_ALPHA]
                .map(type => iterator.get(type)).filter(Boolean);
            // Pango foreground attributes otherwise override the animated Clutter color.
            animated.filter(attribute => colors.some(color => attribute.equal(color)));
            text.set_attributes(animated);
            const originalColor = text.get_color();
            text.set_color(from);
            this._textFades.add(text);
            text.ease_property('color', to, {
                duration: 260,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onStopped: () => {
                    if (text.get_attributes().equal(animated)) text.set_attributes(attributes);
                    text.set_color(originalColor);
                    this._textFades.delete(text);
                },
            });
        }
    }
}
