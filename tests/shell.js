// Run in a disposable GNOME Shell with tests/windows.js open and animations off.
import GLib from 'gi://GLib';
import {chooseColor} from '../policy.js';
import {sampleScreenColor} from './pixels.js';

export async function run(Main) {
    const extension = Main.extensionManager.lookup('chromabar-blur-fade-test@pakovm-git').stateObj;
    const windows = global.get_window_actors().map(actor => actor.meta_window);
    const dark = windows.find(window => window.get_title() === 'Chromabar dark');
    const light = windows.find(window => window.get_title() === 'Chromabar light');
    if (!dark || !light) throw new Error('Open tests/windows.js in the disposable shell first');
    const checks = [];
    const wait = (predicate, label) => new Promise((resolve, reject) => {
        const start = GLib.get_monotonic_time();
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 10, () => {
            const elapsed = (GLib.get_monotonic_time() - start) / 1000;
            if (predicate()) {
                checks.push({check: label, milliseconds: Math.round(elapsed)});
                resolve();
                return GLib.SOURCE_REMOVE;
            }
            if (elapsed > 2000) {
                reject(new Error(`${label}: ${extension._background}`));
                return GLib.SOURCE_REMOVE;
            }
            return GLib.SOURCE_CONTINUE;
        });
    });
    const css = text => extension._background?.includes(text);
    const screenColor = async () => {
        await new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => {
            resolve();
            return GLib.SOURCE_REMOVE;
        }));
        const monitor = Main.layoutManager.primaryMonitor;
        const colors = await Promise.all([0.25, 0.75].map(fraction => sampleScreenColor(
            monitor.x + Math.floor(monitor.width * fraction), monitor.y + Main.panel.height + 3)));
        return `background-color: rgb(${Object.values(chooseColor(...colors)).join(', ')})`;
    };
    const originalWorkspace = dark.get_workspace();
    Main.overview.hide();
    await wait(() => !Main.overview.visible, 'Leave Overview');
    try {
        light.unmaximize();
        dark.unmaximize();
        light.move_to_monitor(Main.layoutManager.primaryIndex);
        dark.move_to_monitor(Main.layoutManager.primaryIndex);
        const monitor = Main.layoutManager.primaryMonitor;
        const width = Math.min(500, monitor.width - 40);
        const height = Math.min(400, monitor.height - Main.panel.height - 40);
        for (const window of [dark, light])
            window.move_resize_frame(false, monitor.x + 20, monitor.y + Main.panel.height + 20, width, height);
        await wait(() => [dark, light].every(window => {
            const rect = window.get_frame_rect();
            return window.get_monitor() === Main.layoutManager.primaryIndex &&
                rect.x === monitor.x + 20 && rect.y === monitor.y + Main.panel.height + 20 &&
                rect.width === width && rect.height === height;
        }), 'Wayland fixtures finish moving to the panel monitor');
        await wait(() => css('background-gradient-direction: vertical'), 'Initial desktop style');
        const start = GLib.get_monotonic_time();
        dark.maximize();
        const darkColor = await screenColor();
        await wait(() => css(darkColor), 'Maximize dark window');
        if ((GLib.get_monotonic_time() - start) / 1000 >= 350)
            throw new Error('Maximization update took too long');
        light.activate(global.get_current_time());
        await wait(() => !extension._updateTimeout && css(darkColor),
            'Floating window does not change maximized detection');
        light.maximize();
        const lightColor = await screenColor();
        await wait(() => css(lightColor), 'Topmost maximized window wins');
        light.minimize();
        await wait(() => css(darkColor), 'Minimized window is ignored');
        dark.move_to_monitor(1);
        await wait(() => css('background-gradient-direction: vertical'), 'Other monitor does not affect panel');
        dark.move_to_monitor(0);
        await wait(() => css(darkColor), 'Return maximized window to panel monitor');
        const workspace = global.workspace_manager.append_new_workspace(false, global.get_current_time());
        workspace.activate(global.get_current_time());
        await wait(() => css('background-gradient-direction: vertical'), 'Empty workspace uses wallpaper');
        originalWorkspace.activate(global.get_current_time());
        await wait(() => css(darkColor), 'Return to maximized workspace');
        dark.unmaximize();
        await wait(() => css('background-gradient-direction: vertical'), 'Unmaximize restores gradient');
        return checks;
    } finally {
        originalWorkspace.activate(global.get_current_time());
        light.unminimize();
    }
}
