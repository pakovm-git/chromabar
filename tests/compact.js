import GLib from 'gi://GLib';
import {panelStyle} from '../policy.js';

// Run in a disposable light-mode session with Compact Top Bar enabled and no windows.
export async function run(Main) {
    const extension = Main.extensionManager.lookup('chromabar@pakovm-git').stateObj;
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    Main.overview.hide();
    await delay(800);
    const queue = extension._queueUpdate;
    extension._queueUpdate = () => {};
    const button = Main.panel.statusArea.quickSettings;
    const walk = actor => [actor, ...actor.get_children().flatMap(walk)];
    const checks = [];
    try {
        for (const value of [240, 25]) {
            Main.overview.show();
            await delay(700);
            Main.overview.hide();
            await delay(700);
            if (!Main.panel.has_style_class_name('transparent-top-bar--transparent'))
                throw new Error('Expected Compact Top Bar transparency');
            if (value === 25)
                Main.panel.add_style_pseudo_class('hover');
            extension._applyStyle(panelStyle({r: value, g: value, b: value}, true));
            await delay(650);
            if (Main.panel.get_theme_node().get_background_color().alpha !== 0)
                throw new Error('The panel must not tint the sampled background');
            const icons = walk(button).filter(actor =>
                actor.mapped && actor.has_style_class_name?.('system-status-icon'));
            if (!icons.length) throw new Error('Expected visible Quick Settings icons');
            const expected = value === 25 ? '#ffffffe6' : '#000000e6';
            for (const actor of [button, ...icons]) {
                const color = actor.get_theme_node().get_foreground_color().to_string();
                if (color !== expected)
                    throw new Error(`${actor.style_class}: expected ${expected}, got ${color}`);
            }
            checks.push(`Quick Settings uses ${expected} after Overview`);
        }
        return checks;
    } finally {
        Main.panel.remove_style_pseudo_class('hover');
        extension._queueUpdate = queue;
        queue.call(extension);
    }
}
