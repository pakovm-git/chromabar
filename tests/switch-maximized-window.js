import GLib from 'gi://GLib';
import {sampleScreenColor} from './pixels.js';

export async function run(Main, uuid) {
    const extension = Main.extensionManager.lookup(uuid).stateObj;
    const windows = global.get_window_actors().map(actor => actor.meta_window);
    const dark = windows.find(window => window.title === 'Chromabar dark');
    const light = windows.find(window => window.title === 'Chromabar light');
    const home = global.workspace_manager.get_active_workspace();
    const away = global.workspace_manager.get_workspace_by_index(home.index() === 0 ? 1 : 0) ??
        global.workspace_manager.append_new_workspace(false, global.get_current_time());
    const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    const stripsFor = window => Main.overview._overview.controls._workspacesDisplay._workspacesViews
        .flatMap(view => (view._workspacesView ?? view)._workspaces ?? [])
        .find(view => view.metaWorkspace === window.get_workspace() && view.monitorIndex === Main.layoutManager.primaryIndex)
        ?._background._windowStrips;
    const results = [];
    let hiddenId = 0;
    let paintId = 0;
    try {
        for (const [source, target, otherWorkspace] of [[dark, light, false], [light, dark, false], [dark, light, true]]) {
            Main.overview.hide();
            for (const window of [dark, light]) {
                window.unminimize();
                window.maximize();
                window.change_workspace(window === target && otherWorkspace ? away : home);
            }
            home.activate_with_focus(source, global.get_current_time());
            await delay(800);
            Main.overview.show();
            await delay(800);
            for (const window of [source, target]) {
                const strip = stripsFor(window)?.get(window);
                const expected = extension._windowColors.get(window);
                if (!strip || !expected || ['r', 'g', 'b'].some(key => strip._color?.[key] !== expected[key]))
                    throw new Error('Both source and destination need their own window-colored strips before selection');
            }
            const expected = extension._windowColors.get(target);
            const pixelChecks = [];
            const pixels = [];
            const wrongStrips = [];
            let frames = 0;
            paintId = global.stage.connect('after-paint', () => {
                const strip = stripsFor(target)?.get(target);
                if (!strip) return;
                frames++;
                if (['r', 'g', 'b'].some(key => strip._color?.[key] !== expected[key]))
                    wrongStrips.push(strip._color);
            });
            hiddenId = Main.overview.connect('hidden', () => {
                if (Main.overview._shown) return;
                pixelChecks.push((async () => {
                    const monitor = Main.layoutManager.primaryMonitor;
                    for (let i = 0; i < 6; i++) {
                        pixels.push(await sampleScreenColor(monitor.x + monitor.width / 4,
                            monitor.y + Main.panel.height / 2));
                        await delay(35);
                    }
                })());
            });
            Main.activateWindow(target, global.get_current_time(), target.get_workspace().index());
            await delay(1000);
            await Promise.all(pixelChecks);
            Main.overview.disconnect(hiddenId);
            hiddenId = 0;
            global.stage.disconnect(paintId);
            paintId = 0;
            const flashes = pixels.filter(pixel => ['r', 'g', 'b'].some(key => Math.abs(pixel[key] - expected[key]) > 2));
            const result = {source: source.title, target: target.title, otherWorkspace,
                frames, pixelChecks: pixels.length, expected, flashes, wrongStrips};
            results.push(result);
            print('SWITCH_MAXIMIZED_WINDOW ' + JSON.stringify(result));
            if (Main.overview.visible || extension._sourceWindow !== target ||
                extension._backgroundActor.opacity !== 255 || !frames || pixels.length !== 6 || flashes.length || wrongStrips.length)
                throw new Error('Selecting a different maximized window must restore its own panel color without a flash');
        }
        return results;
    } finally {
        if (hiddenId) Main.overview.disconnect(hiddenId);
        if (paintId) global.stage.disconnect(paintId);
        Main.overview.hide();
        await delay(800);
        for (const window of [dark, light]) {
            window.change_workspace(home);
            window.unmaximize();
            window.minimize();
        }
        home.activate(global.get_current_time());
    }
}
