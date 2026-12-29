import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';
import {panelStyle} from '../policy.js';
import {sampleScreenColor} from './pixels.js';

// Run in a disposable GNOME session with animations enabled.
export async function run(Main) {
    const extension = Main.extensionManager.lookup('chromabar-blur-fade-test@pakovm-git').stateObj;
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    const descendants = actor => [actor, ...actor.get_children().flatMap(descendants)];
    const label = descendants(Main.panel.statusArea.dateMenu).find(actor => actor instanceof St.Label);
    const text = label.clutter_text;
    const color = () => {
        const foreground = text.get_attributes().get_iterator().get(Pango.AttrType.FOREGROUND);
        if (!foreground) return text.get_color().to_string();
        const {red, green, blue} = foreground.as_color().color;
        const expected = label.get_theme_node().get_foreground_color();
        if (red !== expected.red * 255 || green !== expected.green * 255 || blue !== expected.blue * 255)
            throw new Error('Text foreground attributes must match the current theme');
        return expected.to_string();
    };
    const settings = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    const animations = settings.get_boolean('enable-animations');
    const dark = panelStyle({r: 20, g: 40, b: 60}, true);
    const light = panelStyle({r: 220, g: 230, b: 240}, true);
    const checks = [];
    Main.overview.hide();
    await delay(700);
    const probe = new St.Label({text: 'Color cleanup check'});
    Main.panel._leftBox.add_child(probe);
    probe.ensure_style();
    const originalColor = probe.clutter_text.get_color().to_string();
    const queue = extension._queueUpdate;
    const sample = extension._sampleColor;
    extension._queueUpdate = () => {};
    if (extension._updateTimeout) GLib.source_remove(extension._updateTimeout);
    extension._updateTimeout = 0;
    try {
        extension._applyStyle(dark);
        await delay(400);
        for (const [name, style] of [['Light to dark text', light], ['Dark to light text', dark]]) {
            const before = color();
            extension._applyStyle(style);
            const immediate = color();
            await delay(100);
            const middle = color();
            if (text.get_attributes().get_iterator().get(Pango.AttrType.FOREGROUND))
                throw new Error('Pango must not override the interpolated color');
            await delay(300);
            const after = color();
            if (immediate !== before || middle === before || middle === after || before === after)
                throw new Error(`${name}: expected interpolation, got ${before}, ${immediate}, ${middle}, ${after}`);
            checks.push(name);
        }
        if (probe.clutter_text.get_color().to_string() !== originalColor)
            throw new Error('Completed fades must restore the original raw text color');
        checks.push('Completed fades restore original text properties');
        const walk = extension._panelLabels;
        const sameContrast = panelStyle({r: 64, g: 50, b: 80}, true);
        extension._panelLabels = () => { throw new Error('Background-only update walked panel labels'); };
        try {
            extension._applyStyle(sameContrast);
            await delay(350);
            if (extension._backgroundActor.get_theme_node().get_background_color().red !== 64)
                throw new Error('Background did not change with constant contrast');
            extension._applyStyle(dark);
        } finally {
            extension._panelLabels = walk;
        }
        checks.push('Constant contrast updates only the background');
        extension._applyStyle(light);
        await delay(100);
        const visible = color();
        const fade = text.get_transition('color');
        extension._applyStyle(panelStyle({r: 200, g: 210, b: 220}, true));
        if (!fade || text.get_transition('color') !== fade)
            throw new Error('Background-only change interrupted text fade');
        checks.push('Background changes preserve the running text fade');
        const interrupted = color();
        if (interrupted !== visible) throw new Error('Background change overrode the visible text fade');
        extension._applyStyle(dark);
        if (color() !== interrupted) throw new Error('Retargeting must continue from the visible color');
        await delay(400);
        checks.push('Interrupted fade stays continuous');

        const dot = descendants(Main.panel.statusArea.activities)
            .find(actor => actor.has_style_class_name?.('workspace-dot') && actor.mapped);
        if (!dot) throw new Error('Expected a visible workspace indicator dot');
        const sampleDot = async () => {
            const [x, y] = dot.get_transformed_position();
            const [width, height] = dot.get_transformed_size();
            return JSON.stringify(await sampleScreenColor(Math.floor(x + width / 2), Math.floor(y + height / 2)));
        };
        const beforeDot = await sampleDot();
        extension._applyStyle({...dark, foreground: light.foreground});
        await delay(100);
        const middleDot = await sampleDot();
        await delay(300);
        const afterDot = await sampleDot();
        if (beforeDot === afterDot || middleDot === beforeDot || middleDot === afterDot)
            throw new Error(`Workspace dots must render an intermediate color: ${beforeDot}, ${middleDot}, ${afterDot}`);
        checks.push('Workspace indicator renders an intermediate color');

        extension._applyStyle(light);
        await delay(70);
        Main.overview.show();
        await delay(400);
        if (text.get_transition('color') || color() !== label.get_theme_node().get_foreground_color().to_string())
            throw new Error('Overview must use the Shell theme foreground after text animation');
        Main.overview.hide();
        await delay(700);
        checks.push('Overview respects the Shell theme foreground');

        settings.set_boolean('enable-animations', false);
        await delay(100);
        extension._applyStyle(dark);
        extension._applyStyle(light);
        if (text.get_transition('color') || color() !== label.get_theme_node().get_foreground_color().to_string())
            throw new Error('Reduced motion must apply the final foreground immediately');
        checks.push('Reduced motion skips interpolation');
        settings.set_boolean('enable-animations', true);
        await delay(100);
        extension._applyStyle(dark);
        await delay(70);
        const pendingSamples = [];
        extension._sampleColor = () => new Promise(resolve => pendingSamples.push(resolve));
        const pending = extension._update();
        for (let tries = 0; pendingSamples.length < 2 && tries < 20; tries++) await delay(10);
        if (pendingSamples.length !== 2) throw new Error('Expected two pending screen samples');
        const capture = extension._captureActor;
        const destroy = capture.destroy;
        let destroys = 0;
        capture.destroy = function () {
            destroys++;
            destroy.call(this);
        };
        queue.call(extension);
        if (extension._captureActor) throw new Error('State changes must cancel the previous source capture');
        checks.push('State changes cancel pending captures');
        const parent = Main.panel.get_parent();
        const layer = extension._backgroundGroup;
        extension.disable();
        if (parent.get_children().includes(layer)) throw new Error('Background group survived disable');
        label.ensure_style();
        if (text.get_transition('color') || color() !== label.get_theme_node().get_foreground_color().to_string())
            throw new Error('Disabling must cancel text fades and restore the theme foreground');
        if (probe.clutter_text.get_color().to_string() !== originalColor)
            throw new Error('Disabling during a fade must restore the original raw text color');
        if (Main.panel.has_style_class_name('chromabar-blur-fade-test') || extension._backgroundActor || extension._backgroundGroup || extension._updateTimeout || extension._textFades.size ||
            extension._windows.size || extension._captureActor || extension._sampling)
            throw new Error('Disabling must remove its panel styles, timeout and tracked resources');
        checks.push('Disable cancels text fade and restores theme color');
        extension._sampleColor = sample;
        extension.enable();
        const nextCache = extension._windowColors;
        for (const resolve of pendingSamples) resolve({r: 12, g: 34, b: 56});
        await pending;
        if (destroys !== 1) throw new Error(`Pending capture must be destroyed exactly once, got ${destroys}`);
        if (extension._windowColors !== nextCache || extension._color !== null)
            throw new Error('A sample from the previous enable must not modify the new instance');
        checks.push('Stale samples are ignored after disable and re-enable');
        return checks;
    } finally {
        settings.set_boolean('enable-animations', animations);
        extension._sampleColor = sample;
        probe.destroy();
        if (!extension._windowColors) extension.enable();
        extension._queueUpdate = queue;
        queue.call(extension);
    }
}
