import GLib from 'gi://GLib';
import {panelStyle} from '../policy.js';
import {sampleScreenColor} from './pixels.js';

// Run in a disposable GNOME session with animations enabled.
export async function run(Main) {
    const extension = Main.extensionManager.lookup('chromabar-blur-fade-test@pakovm-git').stateObj;
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    Main.overview.hide();
    await delay(700);
    const queue = extension._queueUpdate;
    extension._queueUpdate = () => {};
    if (extension._updateTimeout) GLib.source_remove(extension._updateTimeout);
    extension._updateTimeout = 0;
    const monitor = Main.layoutManager.primaryMonitor;
    const sample = async () => JSON.stringify(await sampleScreenColor(
        monitor.x + Math.floor(monitor.width * 0.4), monitor.y + Main.panel.height - 2));
    const checks = [];
    try {
        extension._applyStyle(panelStyle({r: 160, g: 35, b: 35}, true));
        await delay(400);
        for (const [label, maximized] of [
            ['Color fade', true],
            ['Solid to gradient', false],
            ['Gradient to solid', true],
        ]) {
            const before = await sample();
            extension._applyStyle(panelStyle({r: 35, g: 70, b: 160}, maximized));
            await delay(100);
            const middle = await sample();
            await delay(300);
            const after = await sample();
            if (before === after || middle === before || middle === after)
                throw new Error(`${label}: expected a rendered intermediate frame, got ${before}, ${middle}, ${after}`);
            checks.push(label);
        }
        return checks;
    } finally {
        extension._queueUpdate = queue;
        queue.call(extension);
    }
}
